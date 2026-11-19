# M3 Music: design

Date: 2026-11-19 · Milestone 3 of `docs/specs/2026-11-17-roomencore-design.md` (§9) · Status: approved 2026-11-19

Inputs: the main spec, the M0 spike (`docs/spikes/2026-11-17-m0-music-search.md`), and the M3 Apple Music spike (`docs/spikes/2026-11-19-m3-apple-music-library.md`), which replaces M0's Apple Music decision.

"My call" marks a choice Claude proposed that the user has not ruled on yet.

## 1. Intent and why

Apple Music and Spotify are the user's main services, and more will follow. M3 turns RoomEncore from a remote control into a music app. You can:

- find music in your services;
- browse your own library;
- play it on any room, or add it to the queue;
- manage your playlists.

The user wants to manage **Apple Music playlists** properly (create, add, reorder, remove, rename, delete) and to get **personal radio**, meaning Apple's personal station and other stations. Spotify playlist editing is also in M3 (user decision).

Services differ a lot in what they allow. So each service is a **provider** that declares what it can do, and the app shows only what the connected providers offer. Adding a service later means adding one provider module. Nothing else changes.

## 2. Goals

1. **Unified search** across connected services, with results grouped by service (main spec §2.1). Search is fast type-ahead with filter chips: Songs, Albums, Artists, Playlists, Stations.
2. **Library browse** per service:
   - playlists, saved albums, artists and songs where the service has them;
   - stations and personal radio where the service has them;
   - Sonos favourites and Sonos playlists.
3. **Playback of anything browsable** in a chosen room or group, with the four existing enqueue modes: play now, play next, add to end, replace queue. Stations start playing directly.
4. **Playlist management**:
   - create, add tracks, remove tracks, reorder, rename and delete;
   - for Apple Music library playlists the user made, Spotify playlists the user owns or collaborates on, and Sonos playlists.
5. **Add to playlist** from any track: in search, in the queue, in now playing, and in a playlist.
6. **Radio and suggestions from the services**:
   - Apple personal station, recent stations, and "Made for You" and "Recently played" shelves on Home;
   - Spotify recently played on Home.
7. **Account connection screens** in Settings: connect, see status, reconnect and disconnect each service.
8. **Everything over the API.** Every feature above is a documented `/api/v1` endpoint (main spec §2.2). This lets M4 add the HA actions `search`, `get_playlists`, `get_favorites`, `get_recent` and `add_to_playlist` without new server work.

## 3. Non-goals

- We never stream audio. The speakers play from the service, and the queue is the Sonos queue (main spec §3).
- No playback in the browser (no MusicKit JS or Spotify Web Playback SDK).
- No moving playlists between services. You cannot add an Apple track to a Spotify playlist. Sonos playlists are the one cross-service list.
- No lyrics, credits, podcasts or audiobooks.
- No services beyond Apple Music, Spotify and Sonos's own favourites and playlists in M3. The generic Sonos-link provider is written for any service but is tested only with Spotify.
- No local suggestion engine. That is M5. M3 shows what the services themselves recommend.
- No per-person accounts. Each service has one account for the whole household, and every paired client sees the same library (user decision). Per-person accounts may come later.

## 4. Anti-goals (failure even if it works)

- **Service tokens leak.**
  - Tokens are the Apple user token, Spotify refresh and access tokens, and Sonos-link tokens.
  - A leak means one of them appears in an API response, a WebSocket message, a log line, an error message, or the PWA's storage.
- **Search feels laggy.** Typing must not wait for the slowest service, and one slow or broken service must not blank the results.
- **End users need a developer account for basic search and playback** (main spec §4).
  - Apple Music needs none.
  - Spotify works through the Sonos link without one.
  - A Spotify developer app is an opt-in upgrade.
- **Playlists get damaged.** An edit must never reorder, drop or duplicate tracks the user didn't touch. This includes a failed or partly applied edit.
- **Spotify or Apple brand look** (main spec §4). Service names appear as plain text labels. Service logos are not used in M3 (my call).

## 5. Constraints

- **Apple Music is unofficial.**
  - It uses the music.apple.com web player's developer token (scraped, about 70 days) plus the user's `media-user-token` cookie (about 180 days), against `amp-api.music.apple.com`, with an apple.com `Origin`.
  - Apple can break this at any time, so all of it sits inside the Apple provider.
  - Endpoints and behaviour are in the M3 spike doc.
- **Spotify Web API in 2026 (developer mode):**
  - the app owner needs Premium, and the app stops when Premium lapses;
  - at most 5 users per app;
  - redirect URIs must be https or a loopback literal (`http://127.0.0.1:PORT/…`), never `localhost` or a LAN http address;
  - search returns at most 10 results per type per call;
  - playlist items are readable only for playlists the user owns or collaborates on;
  - playlist endpoints are `/playlists/{id}/items`;
  - saving and removing goes through `PUT/DELETE /me/library` with URIs;
  - recommendations and related artists may be gone, so Spotify radio is best effort.
- **Spotify through the Sonos link (SMAPI)** works for search and browse without a developer app (M0). It cannot edit playlists.
- **Sonos playback** of service items needs the household's account details for that service: `sid`, `sn`, and the `desc` token string in the DIDL. They differ per household and per service account.
- **Library edits** reach the Apple Music apps after about 3 s. The UI must not assume it can read back its own write at once.
- **Server budget**: Pi-class hardware. Provider calls are async (aiohttp is already a dependency). No new heavy dependencies.

## 6. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Provider per service with capabilities; Spotify upgrade plus fallback.** Spotify starts on the generic Sonos-link provider: search, browse and play, with no developer app. Connecting the user's own Spotify developer app switches Spotify to a dedicated provider that adds playlist editing, saved music and recently played. Apple Music is a full provider using the web-player token. | Two Spotify implementations to maintain. But nobody is forced into a developer account, and editing is there for those who want it. |
| B | Spotify through the Web API only. | Simpler, but every Spotify user needs Premium, a developer app and one of 5 user slots. That breaks the main spec's anti-goal on developer accounts. |
| C | Everything through SMAPI, Apple included. | Apple's SMAPI `getAppLink` fails (M0). No playlist editing on any service. |
| D | Apple through the user's own Apple developer key (official MusicKit). | Official and stable, but needs a paid Apple developer account. Kept as a possible later fallback inside the Apple provider (user said "could be optional later"). |

The user picked A ("A: upgrade + fallback") and Apple approach 1 (web-player token plus the user's cookie).

## 7. Design

### 7.1 Server layout (my call)

```
server/src/roomencore/music/
  model.py        # MediaItem, Page, Capability, refs
  registry.py     # connected providers, capability lookup, fan-out search
  accounts.py     # secret store (data dir), never serialised to clients
  sonos_accounts.py  # discover sid/sn/desc per service from the household
  providers/
    base.py       # Provider Protocol
    apple/        # client.py (amp-api + dev token), provider.py, sonos.py (URI/DIDL)
    spotify_web/  # client.py (Web API + PKCE), provider.py, sonos.py
    smapi/        # generic Sonos-link provider (Spotify fallback, later services)
    sonos_local/  # Sonos favourites + Sonos playlists via the SonosBackend
    fake.py       # FakeProvider for tests
server/src/roomencore/api/music.py, api/accounts.py
```

Each file stays small and single-purpose (CLAUDE.md).

### 7.2 Common model

- **`MediaItem`**:
  - `ref`, `kind` (`track | album | artist | playlist | station | shelf`), `title`, `subtitle`, `art_url`, `duration_s`;
  - `playable`, `browsable` (has children), and `editable` (playlist the user may edit);
  - `provider` (`apple`, `spotify`, `sonos`, or a SMAPI service id).
- **`ref`** is an opaque string `provider:kind:id`, for example `apple:playlist:p.AbC`. Clients never parse it. The server routes on the prefix. Spotify keeps the provider id `spotify` under both implementations, with Spotify URIs as ids, so refs, favourites and scenes survive the upgrade (my call; the builder checks that SMAPI ids map onto Spotify URIs).
- **`Page`** is `{items, next}`, where `next` is an opaque cursor or null. Lists are paged everywhere.
- **`Capability`** values:
  - `search`, `library` (saved playlists, albums, artists and songs);
  - `playlist_edit`, `save` (add to or remove from library);
  - `stations` (radio), `recommendations` (Home shelves), `recent`.

### 7.3 Provider protocol

Every provider implements `id`, `name`, `capabilities()` and `status()` (connected / needs_reconnect / not_connected). It then implements the methods for the capabilities it declares:

- `search(q, kinds, limit)`
- `library(kind, cursor)`
- `children(ref, cursor)`: the tracks of an album or playlist, or an artist's top songs and albums
- `stations()`, `recommendations()`, `recent()`
- `create_playlist(name)`, `add_to_playlist(pl, refs)`, `remove_from_playlist(pl, positions_or_ids)`, `reorder_playlist(pl, ordered_ids)`, `rename_playlist`, `delete_playlist`
- `save(ref)`, `unsave(ref)`
- `sonos_target(ref) -> PlayTarget`: a URI plus DIDL metadata, and whether to use **enqueue** (tracks, albums, playlists) or **set transport URI** (stations)

The registry asks providers for capabilities. The API and UI never branch on provider names.

What each provider offers in M3:

| Provider | search | library | playlist_edit | save | stations | recommendations | recent |
|---|---|---|---|---|---|---|---|
| Apple Music | ✓ | ✓ | ✓ (own playlists, `canEdit`) | ✓ | ✓ personal, recent | ✓ | ✓ |
| Spotify (dedicated, developer app) | ✓ | ✓ | ✓ (owned/collab) | ✓ | if the endpoint still exists | – | ✓ |
| Spotify (Sonos link) | ✓ | ✓ (whatever SMAPI browse exposes) | – | – | – | – | – |
| Sonos | – | ✓ favourites, Sonos playlists | ✓ Sonos playlists | – | – | – | – |

### 7.4 Playing items on Sonos

1. `POST /api/v1/groups/{group_id}/play` already exists for transport. Media goes through a new `POST /api/v1/groups/{group_id}/queue/items` with `{ref, mode}`.
2. The server resolves the ref with `provider.sonos_target(ref)`. Then it either calls the existing `backend.enqueue(group_id, uri, didl, mode)` as a background task with a `queue_changed` push (as today), or, for stations, a new backend method `play_uri(group_id, uri, metadata)` (SetAVTransportURI then play).
3. The existing raw `{uri, metadata}` enqueue stays for Sonos favourites and for M4.

**Playing in context** (my call). Tapping track 5 of an album, a playlist or an artist's top songs plays that whole list starting at track 5. This matches other music apps.
- The body is `{ref, mode, context?, start?}`, where `context` is the album or playlist ref and `start` is a 0-based index into it.
- With a context, "play now" and "replace queue" queue the whole container and then call `queue_play` at the right position.
- "Play next" and "add to end" ignore the context and queue only the track.
- A track in search results has no context, so it plays alone.

**From the queue and now playing back to a ref** (my call). Queue and now-playing items gain a nullable `ref`. Each provider parses its own Sonos URIs back into refs.
- Apple song ids and Spotify track URIs map back.
- Radio, share-link items and items from other apps may not; their `ref` is null.
- When `ref` is null:
  - "Add to playlist" offers Sonos playlists only, using the raw URI and metadata.
  - "Go to album" and "Go to artist" are hidden.

URI patterns:

- **Apple Music:** from the spike. All need the discovered account values.
  - Library playlist: `x-rincon-cpcontainer:1006206clibraryplaylist%3Ap.<id>?sid=…&flags=8300&sn=…`
  - Catalogue playlist: `…1006206cplaylist%3Apl.<id>`
  - Album: `…1004206calbum%3A<id>`
  - Station: `x-sonosapi-radio:radio%3Ara.<id>…` with class `audioBroadcast`
  - Single song: `x-sonos-http:song%3A<id>.mp4?sid=204&flags=8232&sn=…`, item id `10032020song%3A<id>` (verified M3 Task 1).
- **Spotify:** verified M3 Task 1. sid is read from the household (9 here, not 12). Track `x-sonos-spotify:spotify%3Atrack%3A<id>?sid=<sid>&flags=8232&sn=…` (item id `00032020…`); album `x-rincon-cpcontainer:1004206cspotify%3Aalbum%3A<id>?…&flags=8300…`; playlist `…1006206cspotify%3Aplaylist%3A<id>…`. desc `SA_RINCON<sid·256+7>_X_#Svc<…>-0-Token`.
- **Fallback for any unverified pattern:** SoCo's share-link plugin with the service's public URL (music.apple.com or open.spotify.com). M0 proved this path for Apple albums. It needs no account values.
- **First plan step:** a short manual check on the real speakers, muted, confirms the unverified patterns (Apple song, Apple album, Spotify track/album/playlist) before code depends on them.

**Account discovery** (`sonos_accounts.py`, my call):

- Read `sid`, `sn` and the `desc` token from the household's existing items for that service: Sonos favourites first, then recently played.
- The builder may also use the speaker's account listing if it gives the same values more reliably.
- Results are cached in the data dir and refreshed when a play fails with a Sonos auth error.
- If nothing is found, the account screen says: "Save any Apple Music item as a Sonos favourite in the Sonos app once, then press Retry." Until then, play falls back to share links.

### 7.5 Account connection

All secrets live in `data_dir/accounts.json` (mode 0600). The API returns only status: connected, account name or storefront, expiry, and capabilities. Secrets are redacted in logs by a log filter, with a test that fails if a known token string shows up in captured logs.

**Apple Music, guided cookie paste.** The user accepted this for M3. A phone-friendly way to connect is wanted later; keep the connect API generic so a second method can be added.

1. Settings → Music accounts → Apple Music → Connect.
2. The screen explains: on a computer, open music.apple.com and sign in; open the browser's developer tools → Storage/Application → Cookies → `music.apple.com`; copy the value of `media-user-token`. It shows short steps for Safari, Chrome and Firefox. No screenshots of Apple's site.
3. The user pastes the value. The server checks it with `GET /v1/me/storefront`. On success it stores the token and storefront and shows "Connected (storefront NO)".
4. The developer token is fetched by the server itself: scraped from the web player bundle, cached with its `exp`, refreshed when fewer than 7 days remain or on any 401.
5. If a 401 persists after a fresh developer token, the user token is marked `needs_reconnect` and the UI shows a reconnect banner.

**Spotify, Sonos link** (existing M0 flow, the default):

1. Connect → the server starts `begin_authentication` and returns the link URL.
2. The user opens it and signs in at Spotify through Sonos.
3. The user presses "I've signed in". The server completes the authentication and stores the token pair.

**Spotify, developer-app upgrade** (opt-in, "Advanced"):

1. The screen tells the user to create an app on the Spotify developer dashboard and add the redirect URI `http://127.0.0.1:8585/callback`. Fixed port, my call. Nothing listens there.
2. The user pastes the client ID. No client secret: the flow uses PKCE.
3. The server builds the authorise URL with PKCE and the scopes:
   - `playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public`
   - `user-library-read user-library-modify user-read-recently-played`
4. The UI shows "Open Spotify". The user approves. Their browser then lands on a page that fails to load at 127.0.0.1.
5. The user copies that address and pastes it back. The server checks `state`, exchanges the code, and stores the refresh token. Spotify then switches to the dedicated provider.
6. If the refresh token is revoked or the app stops (for example, Premium lapses), Spotify drops back to the Sonos-link provider when that is still linked, and shows a banner.

**How the two Spotify implementations live together** (my call):
- The registry has one `spotify` entry. Behind it is the dedicated provider when connected, otherwise the Sonos-link provider. Status and capabilities are reported for whichever is active.
- The upgrade does not require a Sonos link, but keeps it if there is one, as the fallback.
- While the dedicated provider is active, everything goes through the Web API, search included.
- Playback uses the household's discovered Spotify account values in both cases, with share links as the fallback.
- Disconnect on the Spotify card removes the developer app. A second "Unlink Sonos link" action removes the fallback.
- **If Sonos-link ids don't map onto Spotify URIs** (checked early in the plan): refs differ between the two implementations, and saved refs are translated on upgrade by looking them up through the Web API. In M3 the only saved refs are "recently used playlists", so they are simply dropped. No translation table.

### 7.6 Unified search

- `GET /api/v1/search?q=&kinds=&providers=` fans out to every provider with `search`, in parallel.
- Each provider gets a timeout of 2.5 s (my call).
- The response is grouped by provider: `{groups: [{provider, name, status: ok|timeout|error|needs_reconnect, top, sections: {track: [...], album: [...], ...}}]}`.
- There is no cross-service merging or ranking. Each service keeps its own order, which matches "grouped by service" in the main spec.
- The group order is set by the user (Settings, default Apple then Spotify then others; my call).
- The PWA debounces typing by 250 ms and cancels stale requests.
- The server caches identical queries for 60 s.
- Spotify's limit of 10 per type is fine for the first page. "Show all" on a section pages through `GET /api/v1/search/more?provider=&kind=&q=&cursor=`.

### 7.7 API (under `/api/v1`, bearer token)

| Method + path | Purpose |
|---|---|
| `GET /music/providers` | providers with status and capabilities |
| `POST /music/accounts/{provider}/connect` | start a connect flow (body per provider: Apple token / Spotify client id / nothing for Sonos link) → next step |
| `POST /music/accounts/{provider}/complete` | finish (Sonos link done / Spotify redirect URL) |
| `DELETE /music/accounts/{provider}` | disconnect, delete secrets |
| `GET /search`, `GET /search/more` | §7.6 |
| `GET /music/{provider}/library/{kind}?cursor=` | playlists, albums, artists, songs, stations, favourites |
| `GET /music/items/{ref}` and `/music/items/{ref}/children?cursor=` | details and tracks of an album, playlist or artist |
| `GET /music/home` | shelves: personal station, recently played, Made for You, favourites; each shelf `{title, provider, items}` |
| `POST /music/{provider}/playlists` | create `{name}` |
| `PATCH /music/playlists/{ref}` | rename |
| `DELETE /music/playlists/{ref}` | delete (the UI confirms first) |
| `POST /music/playlists/{ref}/items` | add `{refs, position?}` |
| `DELETE /music/playlists/{ref}/items` | remove `{entries}` (entry ids from children, not positions alone) |
| `PUT /music/playlists/{ref}/order` | reorder `{entries}` (full new order, checked against current) |
| `PUT`/`DELETE /music/library/{ref}` | save / unsave |
| `POST /groups/{group_id}/queue/items` | play or enqueue a ref `{ref, mode, context?, start?}` → 202, push `queue_changed` |

Errors use the existing error shape. New codes: `provider_not_connected`, `provider_auth_expired`, `not_supported` (capability missing), `not_editable`, `playlist_changed` (a reorder or remove based on a stale list), and `service_error`.

Refs appear in paths URL-encoded. Encoding is left to the builder.

WebSocket pushes: `music_accounts_changed` and `playlist_changed {ref}`, so other open clients refresh.

### 7.8 Playlist edit safety

- Each playlist track has an **entry id**: Apple's `library-songs` id, a Spotify position plus `snapshot_id`, or a Sonos playlist position plus update id.
- Remove and reorder send entry ids. Before writing, the server re-reads the current list.
- If the list has changed in a way that touches the edit, the server returns `playlist_changed` and the UI reloads. It never guesses.
- Apple reorder replaces the whole track list (PUT), so it is sent only after this check.
- Spotify uses `snapshot_id`.
- Because of Apple's 3 s sync, the server keeps the result of its own write as the truth for a short while (my call: 10 s) instead of re-reading at once.
- Duplicate adds are allowed. Services allow them, and the UI shows a "Already in playlist, add anyway?" note when the server reports the track is present (my call).

### 7.9 PWA

- **Search tab:**
  - A search field with type-ahead, and filter chips for kinds.
  - Results grouped by service, each group with its own status line when it failed or timed out.
  - Track rows keep M2's swipe actions (Play Next / Add to Queue).
  - Tap plays now. Long-press or the "…" button opens the item menu: play now, play next, add to queue, replace queue, add to playlist, go to album, go to artist, save to library.
- **Library tab** (the current `books` tab):
  - Service chips: All, Apple Music, Spotify, Sonos.
  - Then kind chips: Playlists, Albums, Artists, Songs, Stations, Favourites. Only kinds that some connected provider supports are shown.
  - Lists sort by recent or by name.
- **Detail pages** (album, artist, playlist):
  - A header with art, a play button and a shuffle-play button, then the track list.
  - Editable playlists get an Edit mode with drag-to-reorder, remove, rename and delete.
- **Add-to-playlist sheet:**
  - Shows "New playlist" on top, then the editable playlists of the track's own service, then Sonos playlists.
  - Recently used playlists come first.
- **Home:**
  - Music shelves under the existing room content: personal station (one tap plays it in the current room), recently played, Made for You, and favourites.
  - A shelf is hidden when no provider supplies it.
- **Settings → Music accounts:** one card per service with status, the connect flow from §7.5, and disconnect.
- **New view files**, one per view (my call): `search-view`, `library-view`, `detail-view`, `item-menu`, `playlist-sheet`, `accounts-view`, `shelf`.
- **Client:** `packages/client` gains typed calls for §7.7 and a small cache keyed by ref.

### 7.10 Tests

- TDD with `FakeProvider` (in-memory catalogue, library and playlists) and the existing `FakeBackend`. API tests cover:
  - capability routing and `not_supported`;
  - fan-out with one slow or failing provider;
  - enqueue versus `play_uri` by item kind;
  - playlist edit checks (`playlist_changed`);
  - token redaction in responses and logs.
- Each real provider client is tested against a fake HTTP layer with recorded responses. Fixtures are scrubbed of tokens and personal names.
- The Apple developer-token scraper is tested on a saved, trimmed bundle fixture.
- URI/DIDL builders get table tests from the spike's verified values.
- Real services and speakers are checked manually per milestone, muted or at low volume, as today.

## 8. Risks

- **Apple changes the web player** (token scrape, origin check, endpoints). This hits the Apple provider only. Mitigation: a clear `needs_reconnect` or `service_error` status. A later fallback is the user's own developer key (approach D).
- **The Spotify developer app stops** when Premium lapses or Spotify changes developer mode again. The Sonos-link fallback keeps search and play working.
- **Account discovery fails** in a household with no favourites. Share-link playback and a guided "save one favourite" step cover it.
- **Unverified Sonos URI patterns** (Apple song, Spotify items). The plan starts with a muted manual check, and share links are the fallback.

## 9. Changes to the main spec

When this design is approved, update `docs/specs/2026-11-17-roomencore-design.md`:

- **§5:** add the music constraints above.
- **§5:** record that Apple Music no longer uses SMAPI, share links only, and favourites; it uses the web-player provider.
- **§7:** add the provider layer.

## 10. Left to the builder

- Exact Pydantic models, field names and OpenAPI tags, within the shapes above.
- How refs are encoded in URL paths.
- The HTTP fake for provider tests: an aiohttp test server or an injected client seam.
- Cache sizes and lifetimes, other than the timings stated above.
- Which SMAPI browse roots to expose for Spotify-by-link, and how they map to library kinds.
- Whether a Sonos "account listing" call on the speaker beats favourites for account discovery.
- The visual design of the new views, within the existing design language and the backlog in `docs/backlog.md`.
- Artwork sizes: Apple uses `{w}x{h}` templates, Spotify uses image lists. The existing art proxy applies where art comes from speakers.
