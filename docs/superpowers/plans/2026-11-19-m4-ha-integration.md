# M4 HA Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scenes on the server and in the web app, a Home Assistant integration (rooms as media players, scenes, actions, add-on discovery), and a full-page card that is the web app talking through HA.

**Architecture:** The server gains a SQLite file, a `roomencore.scenes` package (store + player) and `/api/v1/scenes`. A HACS integration in `custom_components/roomencore/` keeps one REST+WS connection per server, builds entities from the `state` stream, and offers two HA websocket commands that forward API requests (through a route policy table) and stream server events. The card is the web app's `re-app` with an HA transport plugged into `packages/client`'s existing `fetchFn` and socket-factory hooks, built by Vite in library mode into the integration's `www/`.

**Tech Stack:** Python 3.12 server (FastAPI, stdlib `sqlite3`); integration on HA 2026.10 / Python 3.13 (aiohttp from HA, `pytest-homeassistant-custom-component`); TypeScript, Lit 3, Vite, Vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-11-19-m4-ha-integration-design.md` (approved), parent `docs/specs/2026-11-17-roomencore-design.md` §2.3–2.5, §11.2, §11.5, §11.6.

## Global Constraints

- "We never stream audio; speakers play from the service. The queue is the Sonos queue."
- API under `/api/v1`, bearer token on everything except `/health`. Positions 0-based, volumes 0–100.
- Server tests use `FakeBackend`, never real speakers. Real-speaker checks are manual, muted, on Bathroom. Never interrupt Living Room playback.
- Never re-attach Q:0 while a queue is playing; queue writes go through existing backend methods (which use `sonos/queues.py`).
- Tokens (API token, art key, SMAPI tokens) never appear in logs, HA state attributes, responses to the card, or the repo.
- Entity ids: `media_player.roomencore_<room slug>`, `scene.roomencore_<scene slug>`. Our domain only; never depend on the core Sonos integration.
- Integration: async only, no blocking I/O in the event loop; English UI strings in `strings.json`/`translations/en.json`.
- Minimum server version for the integration: `0.4.0`.
- Built card JS is not committed (`custom_components/roomencore/www/` in `.gitignore`).
- No new server runtime dependencies. Web: no new runtime dependencies.
- Keep files small and single-purpose. TDD: failing test first. Commands: `cd server && uv run pytest -q && uv run ruff check`; `npm test && npm run typecheck` at the repo root; `cd integration-tests && uv run pytest -q && uv run ruff check`.

## Review Focus

1. **Path tricks through the forwarder:** `/api/v1/../x`, `/api/v1/%2e%2e/x`, `/api/v1/ws`, a query string smuggling a second path, an unlisted route → 403 without calling the server (Task 11 tests).
2. **Server restarts or add-on updates while the card is open:** subscribers get a `status: closed` message, then a fresh `state` after reconnect, and the card recovers without reload (Tasks 8 and 11 tests).
3. **A scene names a room that is gone or unavailable:** playing it skips that room and still plays the rest; the editor shows the room as missing, not a crash (Tasks 2 and 6 tests).
4. **Non-admin HA user:** admin-only routes answer 403 and the card hides Link and scene editing (Tasks 7 and 11 tests).
5. **Server older than 0.4.0:** setup fails with a repair issue, never half-works (Task 8 test).

---

### Task 1: SQLite file and scene store

**Files:**
- Create: `server/src/roomencore/db.py`, `server/src/roomencore/scenes/__init__.py`, `scenes/model.py`, `scenes/store.py`
- Test: `server/tests/test_scene_store.py`

**Interfaces:**
- Produces: `open_db(path: Path) -> sqlite3.Connection` (creates `roomencore.db`, `schema_version` table, migrations as a list of SQL strings). `SceneRoom(room_id: str, volume: int)`, `Scene(id: str, name: str, rooms: tuple[SceneRoom, ...], coordinator_room_id: str, source: MediaItem | None, shuffle: bool, repeat: Repeat)` frozen dataclasses. `SceneStore(conn)` with `list() -> list[Scene]`, `get(id) -> Scene` (raises `NotFound`), `create(draft: SceneDraft) -> Scene`, `update(id, draft) -> Scene`, `delete(id) -> None`. `SceneDraft` = Scene without `id`.

- [ ] **Step 1: Write failing tests:** `test_create_assigns_slug_id` ("Dinner time" → `dinner-time`); `test_same_name_gets_suffix` (second "Dinner" → `dinner-2`); `test_rename_keeps_id`; `test_round_trip_survives_reopen` (new connection on the same file sees the scene, source `MediaItem` intact); `test_validation` → `InvalidRequest` for: no rooms, volume outside 0–100, coordinator not among rooms, source kind not `favorite`/`playlist`, empty name; `test_get_missing_raises_not_found`.
- [ ] **Step 2: Run** `cd server && uv run pytest tests/test_scene_store.py -q` → FAIL (module missing).
- [ ] **Step 3: Implement.** Store rows as `(id TEXT PRIMARY KEY, name, body JSON)`; `body` is the scene minus id/name via `to_jsonable`. Writes in a transaction. Reuse `NotFound`/`InvalidRequest` from `errors.py` (add `NotFound` → `(404, "not_found")` if missing).
- [ ] **Step 4: Run** tests → PASS; `uv run ruff check`.
- [ ] **Step 5: Commit** `feat(server): scene store in SQLite`.

### Task 2: Scene player

**Files:**
- Create: `server/src/roomencore/scenes/player.py`
- Test: `server/tests/test_scene_player.py`

**Interfaces:**
- Consumes: `Scene` (Task 1); `SonosBackend.regroup`, `set_room_volume`, `set_play_mode`, `queue_clear`, `enqueue`; `StateStore.snapshot()`.
- Produces: `async def play_scene(backend: SonosBackend, store: StateStore, scene: Scene) -> None`.

- [ ] **Step 1: Write failing tests** (FakeBackend, Kitchen + Bathroom scene, coordinator Kitchen):
  - `test_groups_sets_volumes_modes_and_plays`: afterwards one group with coordinator `RINCON_B` and members {B, C}; room volumes as in the scene; shuffle/repeat set; playing the source uri.
  - `test_rooms_outside_scene_untouched`: Living Room's group, volume and playback unchanged.
  - `test_missing_room_skipped`: a room id not in the household is skipped, the rest still play; if the coordinator is missing the first present room leads.
  - `test_all_rooms_missing_raises_invalid_request`.
  - `test_no_source_only_groups_and_volumes`: playback state not changed.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** in this order: regroup(coordinator, present rooms) → per-room volume → `set_play_mode` → source: `queue_clear` + `enqueue(uri, metadata, "play_now")` for a playlist/queueable favourite, `enqueue(..., "play_now")` alone for a station favourite (`queueable: false`). Use the group id `regroup` returns.
- [ ] **Step 4: Run** → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(server): play a scene`.

### Task 3: Scenes API and event

**Files:**
- Create: `server/src/roomencore/api/scenes.py`
- Modify: `server/src/roomencore/state.py` (add `ScenesChanged` event, `StateStore.scenes_changed()`), `api/ws.py` (send `{"type": "scenes_changed"}`), `app.py` (open DB in `data_dir`, `app.state.scenes`, include router), `server/tests/conftest.py` if fixtures need it
- Test: `server/tests/test_rest_scenes.py`, extend `server/tests/test_ws.py`

**Interfaces:**
- Produces: `GET /api/v1/scenes` → `[Scene]`; `POST /api/v1/scenes` (201) body SceneDraft → Scene; `PUT /api/v1/scenes/{id}` → Scene; `DELETE /api/v1/scenes/{id}` (204); `POST /api/v1/scenes/{id}/play` (202, background like enqueue; failure → existing `EnqueueFailed` event with the coordinator's group id). WS message `{"type": "scenes_changed"}` after create/update/delete.

- [ ] **Step 1: Write failing tests:** CRUD round trip with status codes; 404 for unknown id on get/put/delete/play; 400 body for invalid draft; 401 without token; play returns 202 and the fake ends up grouped; WS client receives `scenes_changed` after POST.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; pydantic request models mirror `SceneDraft`.
- [ ] **Step 4: Run** full server suite → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(server): scenes API`.

### Task 4: Add-on discovery

**Files:**
- Create: `server/src/roomencore/supervisor.py`
- Modify: `server/src/roomencore/app.py` (lifespan calls `announce` when configured), `config.py` (`supervisor_token: str | None` from `SUPERVISOR_TOKEN`, `advertise_host: str | None` from `ROOMENCORE_ADVERTISE_HOST`), `addon/roomencore/config.yaml` (`discovery: [roomencore]`, `hassio_api: true`)
- Test: `server/tests/test_supervisor.py`

**Interfaces:**
- Produces: `async def announce(settings: Settings, token: str, post: Poster = aiohttp_post) -> None`, posting `{"service": "roomencore", "config": {"host": …, "port": settings.port, "token": token}}` to `http://supervisor/discovery` with `Authorization: Bearer <SUPERVISOR_TOKEN>`.

- [ ] **Step 1: Write failing tests:** no supervisor token → `post` not called; with token → one call with that body and header; `post` raising → logs a warning without the token in the message (capture logs, assert token absent).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Host: `advertise_host` if set, else `127.0.0.1` (add-on uses `host_network`, so HA Core on the same host reaches it there). Confirm on the real HA during the manual check (Task 12) and document.
- [ ] **Step 4: Run** → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(server,addon): announce to HA through Supervisor discovery`.

### Task 5: Client scenes API

**Files:**
- Modify: `packages/client/src/types.ts` (`Scene`, `SceneDraft`, `ServerMessage` gains `{type: "scenes_changed"}`), `packages/client/src/api.ts` (`scenes()`, `createScene(d)`, `updateScene(id, d)`, `deleteScene(id)`, `playScene(id)`), `packages/client/src/store.ts` (emit `scenes_changed` to subscribers)
- Test: `packages/client/test/api.test.ts`, `store.test.ts`

- [ ] **Step 1: Failing tests** for each method's method/path/body and for `scenes_changed` reaching subscribers.
- [ ] **Step 2: Run** `npm test -w packages/client` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(client): scenes`.

### Task 6: Web scenes shelf and editor

**Files:**
- Create: `web/src/views/scenes-shelf.ts`, `web/src/views/scene-editor.ts`
- Modify: `web/src/views/home-view.ts` (shelf under now playing), `web/src/app-root.ts` (open editor sheet, refetch on `scenes_changed`), `web/src/app-root.ts` property `canEdit = true`
- Test: `web/test/scenes.test.ts`

**Interfaces:**
- Consumes: Task 5 client methods; Library's favourites/playlists calls for the source picker.
- Produces: `<re-scenes .scenes .canEdit>` firing `play-scene`, `edit-scene`, `new-scene`; `<re-scene-editor .open .scene .rooms .api>` firing `close`, `saved`. `AppRoot.canEdit` (Task 7 sets it false for non-admins).

- [ ] **Step 1: Failing tests:** shelf tap fires `play-scene` and app calls `playScene`; with `canEdit=false` no New/Edit controls; editor: tick two rooms, set a volume, pick a favourite, toggle shuffle, Save → `createScene` called with the exact draft; changing a slider calls no volume API; a scene room not in state shows as "Missing room" and is dropped on save; Delete asks once then calls `deleteScene`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with the existing sheet, row and slider patterns (`web/DESIGN.md`, iOS sizes, tokens). Use the impeccable skill for the editor's layout.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build` → PASS.
- [ ] **Step 5: Commit** `feat(web): scenes shelf and editor`.

### Task 7: Card build with HA transport

**Files:**
- Create: `web/src/card/ha-transport.ts`, `web/src/card/roomencore-panel.ts`, `web/vite.card.config.ts`
- Modify: `web/src/art.ts` (pluggable art URL builder), `web/src/app-root.ts` (attach without pairing; card mode skips token reading and service worker), `web/package.json` (`build:card` script, run by `build`), `.gitignore` (`custom_components/roomencore/www/`)
- Test: `web/test/card.test.ts`

**Interfaces:**
- Consumes (from Task 11, by message shape only): `roomencore/request` {entry_id?, method, path, body?} → {status, body}; `roomencore/subscribe` {entry_id?} → events = server WS messages plus `{type: "status", status: "open"|"closed"}`; `roomencore/info` {entry_id?} → {art_key, entry_id}.
- Produces: `haFetch(hass, entryId?): typeof fetch` returning a `Response` built from {status, body}; `HaSocket implements SocketHandle` mapping status messages to `onStatus`; custom element `roomencore-panel` with `setConfig({entry_id?})` and a `hass` setter; art URLs for http speaker art → `/api/roomencore/art?u=…&key=<art_key>`.

- [ ] **Step 1: Failing tests** with a fake `hass` (`callWS`, `connection.subscribeMessage`, `user.is_admin`): a client GET becomes one `roomencore/request` with path `/api/v1/state`; a 404 `{status, body}` surfaces as `ApiError` with the code; subscribe messages reach the store; `status: closed` then `state` recovers; non-admin → `canEdit=false` and no Link button in Music services; art URL uses the key; `setConfig` without `entry_id` works.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Vite library build of `roomencore-panel.ts` → `../custom_components/roomencore/www/roomencore-panel.js`, one ES file, Lit bundled, fonts inlined or dropped in favour of HA's font. Map HA theme variables (`--primary-text-color`, `--card-background-color`) onto the app tokens where they exist.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build` → PASS; the JS file exists.
- [ ] **Step 5: Commit** `feat(web): Home Assistant card build`.

### Task 8: Integration skeleton, connection, config flow

**Files:**
- Create: `custom_components/roomencore/{__init__.py, manifest.json, const.py, client.py, config_flow.py, strings.json, translations/en.json}`, `integration-tests/{pyproject.toml, tests/conftest.py, tests/fake_server.py, tests/test_config_flow.py, tests/test_client.py}`
- Modify: `.github/workflows/ci.yml` (job `integration`: setup-uv, `cd integration-tests && uv run ruff check && uv run pytest -q`)

**Interfaces:**
- Produces: `RoomEncoreClient(session, url, token)` with `async health() -> dict`, `async request(method, path, body=None) -> tuple[int, Any]`, `async get_state() -> dict`, `listen(on_message: Callable[[dict], None]) -> Callable[[], None]` (one WS, reconnect backoff 1/2/5/10/30 s, emits `{type:"status", status}` on open/close), `art(url) -> bytes | None`. `entry.runtime_data = RoomEncoreData(client, state: dict, listeners)`. `MIN_SERVER = "0.4.0"`.
- `tests/fake_server.py`: an aiohttp test server implementing `/api/v1/health`, `/state`, `/ws` and recording requests, reused by Tasks 9–11.

- [ ] **Step 1: Failing tests:** user flow happy path (URL + token) creates an entry; bad token → `invalid_auth`; unreachable → `cannot_connect`; duplicate host:port → abort `already_configured`; hassio discovery → confirm form → entry with discovered host/port/token, no typing; server reporting `0.3.0` → setup fails and a repair issue `server_too_old` exists; client reconnects after the fake server drops the WS and emits closed→open.
- [ ] **Step 2: Run** `cd integration-tests && uv run pytest -q` → FAIL.
- [ ] **Step 3: Implement.** `manifest.json`: domain `roomencore`, name RoomEncore, `config_flow: true`, `iot_class: local_push`, `dependencies: ["http", "frontend", "websocket_api"]`, `codeowners`, `documentation` → repo docs, `version: "0.4.0"`. Use HA's shared aiohttp session.
- [ ] **Step 4: Run** → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(ha): integration skeleton, connection and config flow`.

### Task 9: Media player entities

**Files:**
- Create: `custom_components/roomencore/media_player.py`
- Test: `integration-tests/tests/test_media_player.py`

**Interfaces:**
- Consumes: `entry.runtime_data` state and `client.request` (Task 8); REST routes in `server/src/roomencore/api/rest.py` and `queue.py`.
- Produces: one entity per room, unique id = room id, name = room name, `has_entity_name` with device per room.

- [ ] **Step 1: Failing tests:** entities appear from the first `state`; a new `state` updates state/volume/track/`group_members`; server status closed → all `unavailable`, back on open; services map to requests: play/pause on a member → `/groups/{coordinator}/play|pause`, `volume_set 0.3` → `/rooms/{id}/volume {volume: 30}`, `join` → `PUT /groups`, `unjoin` → `/rooms/{id}/ungroup`, shuffle/repeat → `/play-mode`, `play_media` with `extra.metadata` and `enqueue: next` → `POST /api/v1/groups/{g}/queue {uri, metadata, mode: "next"}`; speaker art goes through HA's media image proxy (no token in `entity_picture`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(ha): room media players`.

### Task 10: Scene entities and actions

**Files:**
- Create: `custom_components/roomencore/scene.py`, `services.py`, `services.yaml`
- Test: `integration-tests/tests/test_scene.py`, `test_services.py`

**Interfaces:**
- Produces: `scene.roomencore_<slug>` per server scene (refetched on `scenes_changed`, removed when gone); actions `roomencore.search(query, kinds?, limit?)`, `get_queue(entity_id)`, `get_playlists()`, `get_favorites()` (all `SupportsResponse.ONLY`), `play(entity_id, item | uri+metadata)`, `enqueue(entity_id, item | uri+metadata, mode)`, `add_to_playlist(playlist_id, item | uri+metadata)`, `play_scene(scene_id | entity_id)`. `config_entry_id` optional field when more than one server.

- [ ] **Step 1: Failing tests:** scene entities follow `scenes_changed` (add, rename, remove); activating calls `POST /api/v1/scenes/{id}/play`; each data action returns the server body shape under a stable key (`{"sections": …}`, `{"items": …}`); `get_queue` resolves the room's group; changing actions send the right request; server 4xx → `ServiceValidationError` with the server's `detail`.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(ha): scenes and actions`.

### Task 11: Card transport commands, policy, art view, frontend registration

**Files:**
- Create: `custom_components/roomencore/{websocket.py, policy.py, art_view.py, frontend.py}`
- Test: `integration-tests/tests/test_policy.py`, `test_websocket.py`, `test_art_view.py`

**Interfaces:**
- Produces the three commands Task 7 consumes (exact shapes there). `policy.allowed(method, path, is_admin) -> bool` over a table of `(method, regex, admin_only)`:
  (paths below are after `/api/v1`; check each against the routers in `server/src/roomencore/api/`)
  - anyone: `GET /state`, `POST /groups/{id}/(play|pause|next|previous|seek|volume|play-mode)`, `POST /rooms/{id}/(volume|mute|ungroup)`, `PUT /groups`, every route under `/groups/{id}/queue` (`api/queue.py`), `GET /music/search`, `GET /music/albums/{service}/{id}`, `GET /music/services`, `GET /library/favorites`, `GET|POST /library/playlists`, `GET|POST /library/playlists/{id}/items`, `GET /scenes`, `POST /scenes/{id}/play`;
  - admin only: `POST /music/services/{name}/link`, `POST /music/services/{name}/link/complete`, `POST /scenes`, `PUT|DELETE /scenes/{id}`;
  - everything else → denied.
- Art view: `GET /api/roomencore/art?u=…&key=…`, `requires_auth = False`, compares `key` in constant time with the entry's random key, forwards to the server's `/api/v1/art` with the token.
- Frontend: static path `/roomencore_static/roomencore-panel.js` → `www/`, `frontend.add_extra_js_url` with a `?v=<version>` cache buster.

- [ ] **Step 1: Failing tests:** policy table cases including every Review Focus #1 path; non-admin vs admin on each admin route; `roomencore/request` forwards with the token and returns `{status, body}` for 2xx and 4xx; denied → error code `forbidden` and the fake server saw nothing; `roomencore/subscribe` first sends current `state`, then forwards `queue_changed`, `scenes_changed`, `status`; unsubscribing removes the listener; `roomencore/info` returns the art key and never the API token; art view: wrong key 401, right key streams bytes from the fake server.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS, ruff clean.
- [ ] **Step 5: Commit** `feat(ha): card transport, route policy, art view`.

### Task 12: HACS release, docs, manual check

**Files:**
- Create: `hacs.json` (`{"name": "RoomEncore", "zip_release": true, "filename": "roomencore.zip", "homeassistant": "2026.10.0"}`), `docs/integration.md`
- Modify: `.github/workflows/ci.yml` (job `release` on tags: `npm ci && npm run build`, zip the contents of `custom_components/roomencore/` as `roomencore.zip`, attach to the GitHub release for the tag), `README.md` (install via HACS custom repository, add-on discovery, coexistence with the core Sonos integration, "not affiliated with Sonos, Inc." stays)

- [ ] **Step 1:** `docs/integration.md` per the design's "Docs" section: entities and attributes, each action with fields and an example response, the three websocket commands with shapes, the policy table, REST routes and WS events, and a minimal example card (≤30 lines) that lists favourites with `roomencore/request` and plays one with `roomencore.play`. Each example is copied from a passing test's data.
- [ ] **Step 2:** CI job; verify locally that `npm run build` produces `custom_components/roomencore/www/roomencore-panel.js` and a `zip` of the folder contains `manifest.json` at its root.
- [ ] **Step 3:** Run all three suites → PASS.
- [ ] **Step 4: Manual check** (with the owner, after the 0.4.0 release, which he approves separately): add-on update, discovery card appears in HA, entities live; card on a scratch dashboard view (not `house-dashboard`) as admin and as a non-admin user; Bathroom muted for scene play; Living Room untouched. Record the advertised host that worked in `docs/integration.md`.
- [ ] **Step 5: Commit** `docs,ci: HACS release and integration reference`.

Release checklist addition (no task, used at release time): bump `custom_components/roomencore/manifest.json` and `MIN_SERVER` alongside the five existing version files.
