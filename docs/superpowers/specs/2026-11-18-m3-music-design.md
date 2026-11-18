# M3 Music: design

Status: approved · 2026-11-18 · Spec: `docs/specs/2026-11-17-roomencore-design.md` §2.1, §5, §9 (M3) · Spike: `docs/spikes/2026-11-17-m0-music-search.md`

## Intent

Today RoomEncore steers music that is already playing. M3 lets you start music from it: search Apple Music and Spotify in one box, play or queue a result on the room you control, open your Sonos favourites and Sonos playlists, and add a track to a Sonos playlist. The point is to stop jumping to Sonify or the Sonos app just to pick something.

Done means: search finds music and plays or enqueues it on the selected room; Library shows favourites and Sonos playlists; a track can be added to a playlist. Server and web tests and lint pass, committed on branch `m3-music`.

## Goals

- **Unified search** (Search tab): type-ahead, results grouped by service (Apple Music, Spotify), filter chips All / Songs / Albums / Playlists. Tap a song plays it now; **tap an album opens it** (album view below); swipe right = Play next, swipe left = Add to queue; a ⋯ button opens Play now / Play next / Add to queue / Add to playlist.
- **Spotify link** (user decision: Apple Music + Spotify): one-time link from the app (open Sonos's link page, log in, come back). Token stored on the server.
- **Album view** (user decision): cover, title, artist, and Play / Play next / Add to queue / Shuffle for the whole album, then its tracks as normal rows (tap plays from that track, swipe/⋯ as everywhere).
- **Library tab**: Favourites and Playlists (Sonos playlists) as two segments. Tap plays; same swipe/⋯ actions. A Sonos playlist opens to show its tracks.
- **Add to playlist**: from search results, queue rows and now playing. Sheet lists Sonos playlists plus "New playlist".
- Everything is in the public API (HA uses it in M4).

## Non-goals (M3)

- Artist results, Spotify/Apple *personal* libraries, editing playlists beyond adding (remove/reorder/rename/delete), other SMAPI services beyond what works generically, recently played, radio search.
- Fixing `docs/backlog.md` look issues.

## Anti-goals

- A tap that waits on the network before the UI reacts (feedback is immediate; the enqueue runs in the background as in M1).
- Search that blanks out because one service is slow or broken.
- Re-attaching Q:0 under a private queue, or anything that interrupts Living Room.
- Tokens in logs, API responses or the repo. Needing a developer account.

## Approaches (picked: B)

| | Approach | Trade-off |
|---|---|---|
| A | Items carry only an id; server resolves uri/metadata at play time | Small payloads, but a new play route, a cache or second lookup per tap (+~0.4 s for Spotify), and the same again for add-to-playlist. |
| **B (picked by user)** | **Items carry `uri` + optional DIDL `metadata`; playing uses the existing M1 enqueue route** | No new play path; background enqueue and private-queue handling reused; HA gets the same shape. Costs a few hundred bytes per item. |
| C | Spotify Web API | Needs a developer account (anti-goal). Ruled out. |

## Design

### Server

- **`MediaItem`** (model): `id, title, subtitle, art_url, kind (track|album|playlist|favorite|station), service, uri, metadata, queueable`. `queueable=false` for radio streams.
- **`music/` package**, behind one protocol `MusicProvider { name; async search(query, kinds, limit) -> list[MediaItem]; async album(album_id) -> (MediaItem, list[MediaItem]) }`:
  - `AppleCatalog`: iTunes Search API over `aiohttp` (already a dependency); `uri` = the `music.apple.com` link (the existing enqueue already plays share links). Country from a new setting `ROOMENCORE_COUNTRY` / add-on option `country` (default `us`). Art upscaled to 600px. **Results cached 10 min** per (query, kinds): iTunes allows ~20 requests/min per IP.
  - `SmapiService`: wraps SoCo `MusicService` (run in a thread). `uri` + DIDL from the SoCo item. Only active when linked. Token file `<data_dir>/music-tokens.json` (mode 600).
  - `FakeProvider` for tests and `ROOMENCORE_FAKE=1`.
  - `Music` registry: fans out to providers concurrently, 4 s timeout each; a failed provider becomes `{service, error}` in its section, others still return.
- **Backend additions** (`SonosBackend` + `FakeBackend` + `SocoBackend`): `get_favorites()`, `get_playlists()`, `get_playlist_items(id, offset, limit)`, `create_playlist(title) -> id`, `add_to_playlist(playlist_id, uri, metadata)`, `queue_item_didl(group_id, position) -> (uri, metadata)`, and `enqueue` learns to **play stations**: a non-queueable uri with mode `play_now` goes through SetAVTransportURI; other modes → `InvalidRequest`.
- **Share links into playlists**: a small helper builds the same container uri + DIDL that SoCo's ShareLinkPlugin sends, so `add_to_playlist` works for Apple links (`AddURIToSavedQueue`). Unproven on real speakers: checked first, silently (playlist writes make no sound).
- **API** (`/api/v1`, bearer token):
  - `GET /music/search?q=&kinds=track,album,playlist&limit=20` → `{sections: [{service, items, error?}]}`
  - `GET /music/albums/{service}/{album_id}` → `{album, tracks}` (Apple: iTunes lookup `entity=song`, cached like search; Spotify: SMAPI `get_metadata`)
  - `GET /music/services` → `[{name, linked, kind: catalogue|smapi}]`: the household's subscribed services plus the Apple catalogue. Apple Music's own SMAPI entry is left out (it fails, M0).
  - `POST /music/services/{name}/link` → `{url}`; `POST /music/services/{name}/link/complete` → `{linked}` (server keeps the pending link code in memory)
  - `GET /library/favorites`, `GET /library/playlists`, `GET /library/playlists/{id}/items?offset&limit`, `POST /library/playlists {title}` → `{id}`
  - `POST /library/playlists/{id}/items` with either `{uri, metadata?}` or `{group_id, queue_position}` (queue rows and now playing; the server reads that queue item's own DIDL, so Spotify queue items keep their account info).

### Web

- `packages/client`: types and methods for the routes above.
- `web/src/views/search-view.ts`: 16px search field, chips, debounce 300 ms, min 2 chars, stale answers dropped (sequence number). Sections by service; a "Link Spotify" row when Spotify is subscribed but not linked.
- `web/src/views/album-view.ts`: pushed view with header controls and track rows; Shuffle = enqueue album with `replace`, turn shuffle on, play.
- `web/src/views/library-view.ts`: segmented Favourites / Playlists, playlist detail, "Music services" row → link flow.
- `web/src/views/media-row.ts`: shared row (art, title, subtitle, swipe, ⋯), reused by search and library.
- `web/src/views/playlist-sheet.ts`: add-to-playlist sheet with "New playlist".
- Feedback: a short toast ("Playing next", "Added to Living Room + 1") shown on tap; failures come back via the existing WS `error` message.
- Apple iOS conventions: 17pt row titles, 44pt targets, large titles. Existing tokens and glass layers.

## Decisions made by Claude (open to change)

1. No artist results in M3. Albums open (user decision). Search *playlists* (Apple/Spotify) still play on tap; opening them is a follow-up.
7. "Play from this track" inside an album enqueues the whole album with `replace` and jumps to that track, so the rest of the album follows.
2. Station favourites play now only; Play next / Add to queue are hidden for them.
3. "New playlist" is in M3: without it a household with no Sonos playlists can't use add-to-playlist.
4. Country is a server setting, default `us` (set `no` for this household).
5. Swipe in search/library: right = Play next, left = Add to queue (not remove).
6. Playlist editing is add-only.

## Real-speaker check (manual, Bathroom, muted)

Apple search → Play next; Spotify link → search → Add to queue; add an Apple and a Spotify track to a test playlist "RoomEncore test" (created and deleted with the user's OK). Living Room untouched.

## Left to the builder

Exact component split, iTunes field mapping, error wording, test layout.
