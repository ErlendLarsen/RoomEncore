# Media list for dashboards — design (2026-11-25)

Roadmap item 7. Owner away; every call below is logged as decisions 63–69 in
`docs/decisions-2026-11-24.md`.

## Why

A Home Assistant dashboard that wants "tap a cover to play it" buttons today has to combine
HA's own media card with the RoomEncore panel, or call three response actions and then fix up
the artwork itself. Speaker artwork is plain `http://<speaker>:1400/...`, which an https
dashboard can't load. The goal is to make those buttons a one-step job, without a hybrid setup.

## Goals

- **One server call** returns favourites, playlists, recent plays and suggestions as sections.
  Each item can be played as it is.
- **One HA response action, `roomencore.get_media`**, returns the same sections. Each item has a
  `cover` link that a dashboard can load straight away, so templates, scripts and third-party
  cards (button-card, Mushroom, auto-entities) can build buttons.
- **One small card, `custom:roomencore-media`**: a grid of cover tiles that plays on tap, for
  owners who want it to just work.

## Non-goals

- Browsing into playlists or albums from the grid. The playlist card and the panel already do that.
- Spotify or Apple library sections. They are slower and paged. The panel covers them.
- New HA entities or sensors holding item lists. Large state attributes bloat the recorder.

## Anti-goals

- Never put the server token or the HA access token in a cover URL. Only the integration's art
  key may appear, and it unlocks nothing but speaker artwork.
- One failing section must not fail the whole call.

## Approaches considered

1. **A server endpoint, a thin HA action and a card (chosen).** One round trip. The card goes
   through the existing proxy and policy, and the cover rewrite is shared with the other cards.
2. **HA only: an action that calls the existing routes three times and merges them.** No server
   change, but the card would have to do the same merge in JS, so the logic would exist twice.
3. **Sensor entities with `items` attributes.** Works in plain templates, but attribute size
   limits and recorder bloat rule it out (decision 64).

## Server: `GET /api/v1/media`

The query takes:

- `sections`: a comma-separated list from `favorites, playlists, recent, suggestions`. The
  default is `favorites,playlists,recent`. Order is kept and duplicates are dropped. An unknown
  name gives a 422.
- `limit`: items per section, 1–50. The default is 12.
- `room_id` (optional): narrows `recent` and `suggestions`, the same way the existing history
  routes do. An unknown room filters them to empty lists, matching `/history/recent` (decision 81).

The reply looks like this:

```json
{"sections": [
  {"id": "favorites", "title": "Favourites", "items": [ITEM, ...]},
  {"id": "recent", "title": "Recently played", "items": [], "error": "unavailable"}
]}
```

`ITEM` is one shape for every section (my call, decision 70):

```json
{"title": "...", "subtitle": "...", "art_url": "http://...", "kind": "playlist",
 "queueable": true, "ref": "sonos:fav:3", "uri": "x-rincon-...", "metadata": "<DIDL...>"}
```

- `title`, `subtitle`, `art_url` (may be null) and `kind` are always there. `queueable` is on
  favourites and playlists; `recent` and `suggestions` carry `playable`/`browsable` instead
  (decision 85).
- `ref` is there whenever the server can name the item by ref. Favourites and playlists get it
  through the same `annotate_refs` / `registry.ref_for_uri` path the queue route uses; when the
  registry can't name one it carries `raw_ref` instead, and is played by `uri`.
  `recent` and `suggestions` always have it, since they are music-v2 `Item`s.
- `uri` and `metadata` are there for favourites and playlists (the `MediaItem` fields), and
  missing for `recent` and `suggestions`.
- Other `MediaItem` fields (`id`, `service`) are kept on favourites and playlists. `recent`
  and `suggestions` keep `provider` and drop the history extras (`played_at`, `rooms`, `score`).

**How to play an item:** if it has `ref`, POST `/groups/{g}/queue/items` `{ref, mode}`;
otherwise POST `/groups/{g}/queue` `{uri, metadata, mode}`. A non-queueable item (a radio
station) can only be played with `play_now`. Section details:

- `favorites` and `playlists` come from the backend, truncated to `limit`.
- `recent` uses the same data as `/history/recent`.
- `suggestions` uses the same data as `/suggestions`.

A section that raises gets `items: []` and `error: "unavailable"`. The exception is logged with
its type only. The section titles are fixed English strings, matching the web app's Home: "Favourites", "Playlists", "Recently played",
"Usually played now" (decision 82).

Who can call it: any token. This is a read, like `/library/favorites`.

## HA integration

**Action `roomencore.get_media`** (response only):

- Fields:
  - `config_entry_id`: optional, as for the other actions.
  - `sections`: a list. The default is the server's default.
  - `limit`: 1–50.
  - `entity_id`: optional, one `media_player.roomencore_*`. It maps to `room_id`.
- It returns the server reply with one extra field on each item, `cover`:
  - A `http:` art URL becomes
    `/api/roomencore/art?u=<encoded>&key=<art key>`, a path relative to HA.
  - An `https:` URL is passed through unchanged.
  - A missing URL gives `null`.
  - `art_url` stays as it is.
- An item can be passed straight to `roomencore.play` / `roomencore.enqueue` as `item`
  (extra keys are ignored). The `item` schema now takes `ref` *or* `uri` (+ `metadata`). With a
  `ref`, the integration posts to `/queue/items`; otherwise to `/queue` as today (decision 71).
  `services.yaml`, `strings.json` and the translations get the new action.
- `MIN_SERVER` becomes `0.10.0`.

**Card proxy policy:** add the row `("GET", "/media", False, {"sections", "limit", "room_id"})`,
open to any HA user.

**Card `custom:roomencore-media`:**

- It is built on `base-card.ts` and the card session like the other small cards, and is
  registered in the same bundle.
- Config:
  - `entity`: required.
  - `room`: optional, as for the other cards.
  - `sections`: default `[favorites]`.
  - `limit`: default 12.
  - `columns`: default 4, range 2–8.
  - `title`: optional. When the card shows exactly one section, that section's title is used.
- Layout:
  - Each section with items is a labelled grid of square cover tiles. The title sits under each
    tile and is clipped to two lines.
  - A missing cover shows the kind's icon.
  - A section that is empty or failed shows one muted line ("Nothing here yet" or "Couldn't load").
- Tap: plays the item now on the card's group, by ref through `playRef` when it has one,
  otherwise by uri through the `/queue` call. Stations stay in the grid, since play-now works
  for them (decision 72).
- The card loads on start and again each time it is connected to the page (view switch).
  No new server events and no polling (decision 73).
- Covers go through `haArtSrc`.
- The card has a preview in the card picker and a stub config, like the other small cards.

## Dashboard and release

- Release as **0.10.0** (server, add-on, integration).
- After install, add a `custom:roomencore-media` card to the `small-cards` view on the
  `scratch-dashboard` dashboard, on Bathroom, showing favourites and recent.
- Update `docs/integration.md`, the HA notes and the changelog.

## Builder rulings (my calls, decisions 70–79)

1. Item shape and play routes: as above (70, 71).
2. Stations are kept; play-now only (72).
3. Refresh: on start and on reconnect; no new events (73).
4. Covers: the card uses `haArtSrc(art_url)`; the HA action builds `cover` with one helper in
   the integration that the art view shares (74).
5. Sections run concurrently (`asyncio.gather`), each under a 5 s timeout; a timeout counts as
   `error: "unavailable"`. History reads are fast sqlite and run inline (75).
6. Favourites and playlists come from the backend as the existing routes do; `room_id` only
   narrows `recent` and `suggestions` (76).
7. Unknown section names: 422 on the server, `vol.In` in HA; the card drops unknown names from
   its config before calling (77).
8. The card passes its resolved room as `room_id` when it has one (78).
9. Against an older server (404 on `/media`), the card shows the "Couldn't load" row. The HA
   action is guarded by `MIN_SERVER` (79).
10. The card sends `sections` as a comma string; the HA action takes a list and joins it.
11. The server code lives in a new `api/media.py` router plus a small `media/sections.py`
    builder; tests use FakeBackend, with one section patched to raise.
