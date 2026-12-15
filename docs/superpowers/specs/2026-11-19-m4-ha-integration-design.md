# M4 — Home Assistant integration, Music panel card, scenes

Parent spec: `docs/specs/2026-11-17-roomencore-design.md` (§2.3–2.5, §9 milestone 4, §11 decisions 2, 5, 6).

## Intent

the owner wants RoomEncore to be the Sonos controller inside Home Assistant (HA) as well as on its own. Concretely:
- replace the Sonora panel on the **Music** view of the `house-dashboard` dashboard with RoomEncore;
- give HA automations rooms as `media_player` entities, scenes, and actions that return data;
- let anyone (web app, API, HA) create and play **scenes**.

Everything is local. The server and web app are LAN-only. HA is the only way in from outside: it is reached remotely over HTTPS (Cloudflare tunnel / Tailscale), so whatever runs inside HA must not need the browser to reach the server directly.

## Goals

1. HACS custom integration `custom_components/roomencore/`, built and released together with the server.
2. Config flow: found automatically when the server runs as the HA add-on; otherwise URL + token by hand.
3. One `media_player` per room, live (push, ≈1 s), `unavailable` when the server is down.
4. Scenes stored on the server; created and edited in the web app with a scene editor; exposed as HA `scene` entities and through `roomencore.play_scene`.
5. HA actions: data-returning `search`, `get_queue`, `get_playlists`, `get_favorites`; changing `play`, `enqueue` (next/end/replace), `add_to_playlist`, `play_scene`.
6. One full-page card, `custom:roomencore-panel`, that is the web app running through HA.
7. Documentation good enough that another agent can later build small dashboard cards without reading the code (see "Docs").

## Non-goals

- Small cards (now playing, queue, search, playlist). Left for a later job, built against the docs from goal 7.
- `get_suggestions`, `get_recent` actions: suggestions and history are M5.
- Zeroconf/mDNS discovery: the add-on path covers the owner; standalone Docker users enter the URL.
- HA media browser (`browse_media`): the card has search and library.
- Scene fields from later milestones: crossfade, sleep timer, EQ.
- Editing the owner's dashboard is not part of the build. Swapping Sonora for the card on the Music view is a separate step after release, done with his OK (HA house rules).

## Anti-goals

- The card lags behind the web app: it must be the same views, so a feature added to the web app shows up in the card without card work.
- A token or the server URL in the browser when using the card.
- Our entities depend on or fight the core Sonos integration (spec §11.2).
- The integration becomes a second API with its own semantics. It forwards; the server decides.
- Playing a scene stops rooms that are not in it.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Card uses only HA entities + hand-written HA actions | Every web-app feature needs a matching action and card mapping; card falls behind. Most work. |
| **B (chosen)** | **Integration forwards API requests and live events over HA's websocket; the card is the web app with HA transport** | Same app everywhere, remote via HA, no token in the browser, any install type. Cost: the forwarder must be strict about what it forwards. |
| C | Add-on ingress + iframe card (how Sonora does it) | Least work, but add-on only, and iframes in the HA iOS app are awkward. |

the owner picked B. Scene creation: the owner picked the **scene editor** (form) over "save current setup".

## Design

### 1. Server: scenes

- Model: `Scene { id, name, rooms: [{room_id, volume 0–100}], coordinator_room_id, source: MediaItem | null, shuffle: bool, repeat: "off"|"all"|"one" }`. `null` source = only group and set volumes.
- Source (my call): a **Sonos favourite or Sonos playlist** only, stored as the `MediaItem` the library returns. These are stable household objects. Search results can carry service session data that may go stale, so the picker does not offer them. To use a search result in a scene, save it as a favourite or add it to a playlist first.
- Storage (my call, from the parent spec §5): one SQLite file `roomencore.db` in the data dir (stdlib `sqlite3`, a tiny schema-version table), so M5's history and settings join it without a migration. Ids are slugs from the name, kept stable on rename.
- Version: `/health` already returns `version`; nothing new needed.
- API (all under `/api/v1`, bearer token):
  - `GET /scenes`, `POST /scenes` (201), `PUT /scenes/{id}`, `DELETE /scenes/{id}` (204), `POST /scenes/{id}/play` (202, runs in the background like enqueue).
  - WS event `{"type": "scenes_changed"}` after any create/update/delete, so clients refetch.
- Play order: group the scene's rooms under the coordinator (rooms already in that group stay; scene rooms leave other groups), set each room's volume, set shuffle/repeat, then play the source (`replace` + play for queueable, direct play for a station). Rooms outside the scene are not touched. Errors go out as the existing WS `error` event for the group.
- Tests with `FakeBackend` only.

### 2. Server: add-on discovery

- Add-on `config.yaml`: `discovery: [roomencore]`, `hassio_api: true`.
- On start, when `SUPERVISOR_TOKEN` is set, the server posts to Supervisor `POST http://supervisor/discovery` with `{"service": "roomencore", "config": {"host": …, "port": 8584, "token": …}}`. The add-on uses `host_network`, so the host HA can reach is the host itself (builder confirms what address works from HA Core). Failure only logs a warning.
- Never log the token.

### 3. Integration (`custom_components/roomencore/`)

- `manifest.json`: domain `roomencore`, `config_flow: true`, `iot_class: local_push`, `dependencies: ["http", "frontend", "websocket_api"]`, version kept in step with the release flow.
- Config flow:
  - `async_step_hassio`: from add-on discovery, a confirm form ("RoomEncore found. Add it?"), no typing.
  - `async_step_user`: URL + token, checked with `GET /api/v1/state`. Errors: cannot connect / invalid token.
  - One entry per server (unique id = server URL host:port).
- Version check (my call): the integration declares a minimum server version (0.4.0, this release). At setup and on every reconnect it reads `/health`; when the server is older, entities stay `unavailable` and an HA repair issue says "Update the RoomEncore server/add-on to X or newer". No graceful degrading.
- Connection: one `aiohttp` client per entry: REST with the token, and one WebSocket to `/api/v1/ws` that reconnects with backoff. The `state` snapshots drive entities; every event is also fanned out to card subscribers (below). Server down → entities `unavailable`, card shows its offline state.
- `media_player.roomencore_<room>` per room (spec §11.2 naming). A room's transport controls its group, like core Sonos. Supported: play, pause, stop (= pause), next, previous, seek, volume set/step, mute, shuffle, repeat, join/unjoin (→ `PUT /groups` / `POST /rooms/{id}/ungroup`), `play_media` (my call: `media_content_id` = the item's `uri`, the DIDL goes in HA's standard `extra: {metadata: …}`; HA `enqueue` values map to ours: play→play_now, next→next, add→end, replace→replace; without metadata only plain URIs and stations are expected to work, and the docs say `roomencore.play` is the full path). `group_members` attribute lists the room entities in its group. `entity_picture`: track art; speaker art goes through HA's own media player image proxy.
- `scene.roomencore_<scene>` per server scene; activate → `POST /scenes/{id}/play`. Entities are added/removed on `scenes_changed`.
- Actions (services, `services.yaml` with selectors, English):
  - `roomencore.search` (query, kinds?, limit?) → response: sections as the API returns them.
  - `roomencore.get_queue` (entity) → items with positions.
  - `roomencore.get_playlists`, `roomencore.get_favorites` → `MediaItem` lists.
  - `roomencore.play` (entity, item | uri+metadata) = enqueue `play_now`; `roomencore.enqueue` (entity, item, mode next|end|replace).
  - `roomencore.add_to_playlist` (playlist_id, item); `roomencore.play_scene` (scene id or scene entity).
  - My call: `group`, `ungroup`, `set_volume` from the parent spec's list are covered by HA's standard `media_player.join`, `unjoin`, `volume_set` on our entities, so no duplicates.
- Card transport (the approach B core), HA websocket commands, admin not required, HA auth required:
  - `roomencore/request` {entry_id?, method, path, body?} → {status, body}. Policy (my call), one table in one file with tests: an explicit list of route patterns + methods, not a prefix. Any HA user: state, transport, volume, grouping, queue, search, albums, library reads, playlist create/add, scenes read/play. HA admins only: music service link/complete, scene create/update/delete. Everything else (including routes added in later milestones until listed) → 403. The card hides admin-only controls for non-admins (`hass.user.is_admin`). Path normalised first (no `..`), `/api/v1/ws` never forwarded. The integration adds the token. Non-2xx is returned as status + body, not an HA error, so the client's existing error handling works.
  - `roomencore/subscribe` {entry_id?} → streams every server WS message (`state`, `queue_changed`, `error`, `scenes_changed`) from the integration's single connection; first message is the current `state`.
  - Speaker art: an HA HTTP view `/api/roomencore/art?u=…` (requires HA auth) that forwards to the server's existing `/api/v1/art`, adding the token as that route's `token` query parameter. `<img>` can't send HA's bearer header, so (my call, at planning) the view checks a random art key the integration makes per entry at start-up; the card gets it once from `roomencore/info` and puts it in the image URL, as the web app does with its art token today. The key only unlocks speaker artwork (the server already refuses anything else). Non-speaker art (https CDN) loads directly as today.
  - `entry_id` optional when there is exactly one entry.
- Frontend: the integration serves `www/roomencore-panel.js` from a static path under `/roomencore_static/` (not `/config/www`) and registers it with `frontend.add_extra_js_url`, so no manual dashboard resource is needed.

### 4. Card `custom:roomencore-panel`

- Built from the web app: the same `re-app` and views, with an HA transport: an `ApiClient` whose `fetchFn` sends `roomencore/request` over `hass.connection`, and a socket factory that wraps `roomencore/subscribe`. `packages/client` already takes both as constructor arguments; web app code paths that assume a browser origin (pairing, token storage, service worker, `location.origin`, art URLs) get a card mode that skips or swaps them.
- Card config: `entry_id` (optional). Fits a panel view; respects HA's theme light/dark (the web app's tokens map from HA theme variables where sensible).
- One self-contained JS file (Lit bundled in), built by CI into `custom_components/roomencore/www/` (spec §11.6: not committed to `main`).

### 5. Web app: scenes

- Home view gets a Scenes shelf: tap plays, a menu edits/deletes, "New scene" opens the editor.
- Scene editor sheet: name; room checklist with a volume slider per ticked room; coordinator (defaults to the first ticked room); source picker (Sonos favourites and Sonos playlists, as in Library); shuffle and repeat toggles; Save / Delete. Changing a slider does not touch the speakers.
- Uses only the public scenes API (spec §2.2).

### 6. Release and distribution

- `hacs.json` at the repo root (`zip_release: true`, filename `roomencore.zip`); CI on a tag builds the card, zips `custom_components/roomencore/` and attaches it to a GitHub release, alongside the existing image job.
- The release flow bumps `manifest.json` too.
- the owner's install: add the repo as a HACS custom repository; the add-on discovery then offers the integration.

### 7. Docs

`docs/integration.md`, written for someone building more cards or automations:
- entities, attributes and supported features;
- every action with fields and an example response;
- the websocket commands `roomencore/request` and `roomencore/subscribe` with message shapes, and how a card gets `hass` and calls them;
- the REST API summary (each route, body, response, error codes) and the WS event types;
- a minimal example card (a few lines) that lists favourites and plays one.

## Constraints

- Spec rules hold: never stream audio; the queue is the Sonos queue; `/api/v1`, bearer token, 0-based positions, volumes 0–100; tests use `FakeBackend`; Apache-2.0; name RoomEncore, "Sonos" only descriptively.
- HA: current HA (2026.10+) APIs; async only in the integration; no blocking I/O in the event loop.
- Real-speaker checks: muted, on Bathroom; never interrupt Living Room.
- Ask before merging, pushing, releasing, and before editing the owner's dashboard.

## Left to the builder

- Integration test approach (pytest-homeassistant-custom-component or a lighter fake server), and how far to test the card (unit tests with a fake `hass.connection`).
- Reconnect timings, exact service field names, translations file layout.
- How card mode is switched in the web app build (separate entry file is expected).
- Exact HA theme-variable mapping.
