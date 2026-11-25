# Small HA cards — design

Roadmap item 6 (an M4 non-goal until now). Owner away; decisions 39–45 in
`docs/decisions-2026-11-24.md`.

## Why

The full `custom:roomencore-panel` card is a whole app and wants a whole view. On a normal
HA dashboard people want one thing per tile: what is playing in this room, its queue, a
search box, a playlist to tap. Today that needs a hybrid of HA's media card plus the panel.

## Goals

- Four Lovelace cards in the existing bundle (`roomencore-panel.js`, already loaded on every
  HA page by `frontend.py`, so no integration change):
  - `custom:roomencore-now-playing` — the mini player for one room; tapping it opens the full
    Now playing sheet (with its queue button) over the page.
  - `custom:roomencore-queue` — that room's Sonos queue, inline in the card.
  - `custom:roomencore-search` — the Search view, playing to that room.
  - `custom:roomencore-playlist` — one playlist (tracks, play, shuffle), or a picker of all
    playlists when none is configured.
- Each card targets a room; several cards on one page share one connection.
- Work in light and dark HA themes, at HA card widths (≈ 300–500 px).

## Non-goals

- New server routes, new websocket commands, `MIN_SERVER` change.
- A visual card editor (YAML config + `getStubConfig` only).
- Library / Home / Rooms / Scenes cards (the panel covers them).

## Anti-goals (M4, still binding)

- Cards reuse the web app's views (`re-mini-player`, `re-now-playing`, `re-queue`,
  `re-search`, `re-playlist`); no second UI.
- No token or server URL in the browser; everything goes through `roomencore/request`.
- The integration only forwards; the server decides (admin policy unchanged).

## Approaches considered

1. **One shared session per HA connection + entry, thin card elements around existing
   views** (chosen). Extract the panel's start/stop/art-key/refused logic into
   `web/src/card/card-session.ts`, refcounted. Cards subscribe to its store and pass an
   explicit group id to views and `Actions` (every `Actions` method already takes one).
2. *Each card runs its own `HouseholdStore`.* Simplest, but N cards = N state loads and N
   subscriptions; rejected.
3. *Embed `re-app` with a "single view" mode.* Drags the nav, dock and push stack into every
   tile and couples cards to app layout; rejected.

## Design

### Session (`card-session.ts`)

- `acquireSession(hass, entryId?) → CardSession` and `session.release()`. Keyed by the
  `hass.connection` object (WeakMap) and `entry_id ?? ""`; the last release stops the store.
- A session holds `store`, `api`, `actions`, `artReady` and the refused/retry state now in
  the panel (30 s retry after `refused`). `hass` is updated through `session.setHass(hass)`
  so callWS/subscribe always use the newest object.
- The panel uses the same session (behaviour unchanged, existing panel tests keep passing).
- **The session owns the store** *(builder-check ruling, my call)*. `re-app.detach()` calls
  `store.stop()`, so the panel hands `app.attach` a thin non-owning view of the session store
  whose `stop()` is a no-op; only the session's last `release()` stops the real store. The
  session watches the status stream itself for `auth_required`/refused (today handled in
  `app-root`) and runs the 30 s retry, notifying both panel and cards.
- With several RoomEncore entries, a card without `entry_id` uses the default entry, like the
  panel.
- Art: `setArtBuilder` is global; the session loads the art key once and sets it, as the
  panel does today.

### Base card (`base-card.ts`)

`RoomEncoreCardBase extends HTMLElement` with a shadow root, the themed `STYLES` (same tokens
as the panel but **following the HA theme**: dark when `hass.themes.darkMode`, else light;
no full-height, no forced `--bg`), and:

- `setConfig(config)` — validates (`entity` must start with `media_player.` when given;
  unknown keys ignored), restarts if `entry_id` changed.
- `set hass(h)` — acquires/updates the session (`session.setHass`), renders.
- `disconnectedCallback` releases the session; `connectedCallback` re-acquires.
- Group resolution, every store change:
  1. `entity` → room id: HA's `hass.entities` display entries carry no `unique_id`, so the card
     asks once per entity with `callWS({type: "config/entity_registry/get", entity_id})` (open
     to non-admins) and caches the returned `unique_id` (= the room id, `media_player.py`) →
     `state.rooms[id].group_id`. If that call fails, or the id is not a known room, it falls
     back to the entity's `friendly_name` matched case-insensitively against room names.
     *(Builder-check ruling, my call.)*
  2. `room` (a room name, case-insensitive) → that room's group.
  3. Neither → the card's own order: playing groups first, then by name. It never reads or
     writes the store's `selectedGroupId`, so it is independent of the panel.
     *(Builder-check ruling, my call.)*
  If the configured room is missing, the card shows a one-line "Room not found: X" notice.
- Shows its own `re-toast` for `toast` events from its views.
- `getCardSize()` per card; `static getStubConfig(hass)` picks the first roomencore
  `media_player` entity in `hass.states` (attribute `roomencore` not needed: match by
  `hass.entities[..].platform === "roomencore"`), else `{}`.
- Registers itself in `window.customCards` with name and description.

### The four cards

| Card | Content | Size | Extra config |
|------|---------|------|--------------|
| now-playing | `re-mini-player`; `expand` opens `re-now-playing` as a full-page sheet; its `queue` opens `re-queue` sheet | 2 | — |
| queue | `re-queue` with `open` and a new boolean `inline` prop (my call): no close button, no scrim, the sheet is static and fills the card's fixed height | 6 | `height` (px, default 420) |
| search | `re-search` with a `SearchModel`; `open` shows `re-music-detail` in place with a back button | 6 | — |
| playlist | `re-playlist` for the playlist whose `id` or `title` (case-insensitive) matches `playlist`; without it, a list from `api.playlists()` and tapping one opens it | 5 | `playlist` |

- Each card owns its own `QueueModel`/`SearchModel` (and `rev` counter), rebuilt when its
  group changes; the session shares only `store`, `api` and `actions` *(my call)*.
- `re-now-playing` gets the store's `rooms`.
- When the room has nothing playing, now-playing shows a slim "Nothing playing in <room>"
  row instead of an empty card.
- Events the cards don't handle (`link-service`, `playlist-add`, `playing-more`, `group`)
  are ignored or toast "Open RoomEncore to do that" — no navigation from a tile.

### Admin

None of the five views uses `canEdit` (it only gates settings, services, accounts and the
scenes shelf), so the cards have no admin handling; the server's policy still refuses
admin-only routes. Queue edits are open to any HA user today and stay so. *(Builder-check
finding.)*

## Testing

Vitest with the existing `fakeHass` in `web/test/card.test.ts`, extended with `entities`
and moved to a shared helper:

- Two cards share one `roomencore/subscribe` and one `GET /state`; removing both unsubscribes.
- Entity → room (via `config/entity_registry/get`, cached) → group; friendly-name fallback when
  the call fails; room-name config; missing room notice; room-less order ignores the panel's
  selection.
- Removing the panel while a card is still on the page keeps the card's stream alive.
- Each card renders its view with the resolved group and calls `Actions` with that group id
  (e.g. play/pause from the now-playing card posts to `/groups/<id>/...`).
- Playlist by title and the picker path.
- `getStubConfig` and `customCards` entries.
- Panel tests unchanged and green.

## Docs

`docs/integration.md`: a "Small cards" section with each card's YAML.

## Left to the builder

Exact markup of the "nothing playing"/"not found" rows, picker row style, file split inside
`web/src/card/`.
