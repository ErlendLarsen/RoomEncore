# 8a.2b House music features: design

Date: 2026-11-26. Branch `feat/8a.2b-house-music`, on top of 8a.2a (house layout). The owner was away while this was
written, so I made the calls below myself. They are logged in `docs/superpowers/away-decisions-2026-11-26.md` under
"8a.2b".

## Intent

The Music page (the panel in house mode, decision 62) handles playback and controls well, but it has little music on
it. 8a.2b adds four things the owner asked for, and reuses what the server already has wherever it can:

1. Music suggestions on the Music page.
2. An easier EQ with bass, treble and loudness. The sub level shows only when the room has a sub. The surround levels
   (TV and music) show only when the room has surrounds.
3. A playlist overview.
4. A search service picker, to choose which music service to search.

## Goals and non-goals

Goals:

- Each feature works against `FakeBackend` and the fake music provider, and has tests.
- API changes are documented in `docs/api.md`, and the OpenAPI spec is regenerated.
- The card layout (not house mode) keeps working.

Non-goals:

- New recommendation logic on the server: no taste model and no new endpoint.
- Scenes that store sub or surround levels.
- Night mode, speech enhancement, and switching surround or the sub on and off.
- A playlist index across services.
- Remembering the chosen search service between visits.

## Approaches and picks

### Suggestions

- A. A new suggestions endpoint with its own ranking. It needs server work and a taste model that nobody asked for.
- B. **Pick.** Reuse `GET /music/home`. It already returns "Usually played now", "Recently played" and each provider's
  own shelves. The app already loads them (`shelves`) for `re-home`, but house mode never showed them. Render them
  with the existing `re-shelf`, below the stage and side panel in `re-house-home`. This change is web only.

### EQ

- A. A separate home theatre endpoint. The panel would need two calls, and the API docs a second section.
- B. **Pick.** Extend the room and the existing `POST /rooms/{id}/eq`.
  - `Room` gains `sub_gain`, `surround_tv` and `surround_music`. Each is an integer from -15 to 15, or `null` when the
    room has no sub or no surrounds.
  - The EQ body takes the same three fields. Sending one the room doesn't have returns `400 invalid_request`.
  - `re-eq-controls` draws a slider only for a value that isn't `null`.
  - Reset also sets any of these levels the room has to 0.

How the SoCo backend gets these values:

- It reads them along with bass, treble and loudness. SoCo provides `sub_gain`, whose getter returns `None` when there
  is no sub, and `surround_volume_tv` and `surround_volume_music`, which work on soundbars only.
- A room counts as having surrounds when it is a soundbar and its home theatre channel map lists rear satellites.
- None of this has been checked on real speakers yet. It needs a manual check at muted or low volume (follow-up).

### Playlist overview

- A. A new page that lists every playlist from every service. That needs a listing across providers, which doesn't
  exist.
- B. **Pick.** In house mode, the Library's Playlists segment shows a cover grid instead of rows. Each tile has the
  cover, the title and a play button, and tapping it opens the existing playlist page.
  - The card keeps rows, because it is narrow and its tests expect rows.
  - Provider tabs already have their own Playlists kind, and stay as they are.

### Search service picker

- A. A dropdown inside the search field. The choice is hidden, and a dropdown is harder to use on touch.
- B. **Pick.** A second row of chips: "All services", then each connected provider that can search.
  - The row shows only when at least two such providers are connected.
  - `SearchModel` gains `provider` and `setProvider`. It passes `providers: [id]` to `GET /search`, which already
    supports that.
  - The choice isn't remembered, so a new visit starts at "All services".

## Decisions (numbered on from 119)

- 120: Suggestions on the Music page are the `/music/home` shelves. There is no new endpoint.
- 121: Sub and surround levels go on the room and the existing EQ endpoint, with `null` meaning the room doesn't have
  them. The spec says "No home theatre settings in early milestones"; this overrides it for these two levels only, and
  night mode and the rest stay out.
- 122: The playlist overview is a cover grid of the Sonos playlists in the Library, in house mode only.
- 123: The search service picker is a row of chips for the connected providers that can search. The choice isn't
  remembered.
