# View album and View artist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** From any Spotify song, open its album or a full artist page.

**Architecture:** The Sonos-linked Spotify (SMAPI) provider supplies a track's album and artist, album tracks, and an artist's top songs and releases; the developer app is used only to split singles from albums. Two new read routes, one new web view, two new menu rows.

**Tech Stack:** FastAPI, SoCo, Lit, Vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-08-artist-album-radio-design.md` (slice 1 only; Start Radio is a later plan).

## Global Constraints
- Tests use fakes only. No real speakers, no Spotify calls.
- Menu items show only for Spotify songs and only when the Sonos link is connected. Hidden, never greyed out.
- HA cards do not show them; the app and full panel do.
- Artist page order: image and name, top songs (10), singles, albums. Without the developer app, or if its call fails, one section titled `Albums and singles`.
- At most 200 releases. SMAPI pages cap at 50.
- No numbered decisions in docs. Keep files small. TDD.

## Review Focus
- The playing track changes while the player menu is open: the page opened is for the song the menu was opened on (Task 4).
- An artist with no top songs, no releases, or only singles: empty sections are omitted, the page still renders (Tasks 1, 3).
- No artist image or the image search finds another artist: placeholder, never the wrong face (Task 1).
- The Sonos link expired: `provider_auth_expired`, as other music calls (Task 2).
- View artist chosen from the full player, a queue sheet or over Search: the new page ends up on top and Back returns (Task 4).

---

### Task 1: SMAPI provider: links, albums, artists

**Files:**
- Modify: `server/src/roomencore/music/smapi.py`, `server/src/roomencore/music/providers/smapi_provider.py`
- Test: `server/tests/test_music_smapi_artist.py` (new)

**Interfaces — Produces:**
- `SmapiService.track_info(item_id: str) -> dict`: the track's SMAPI metadata with keys `artist_id, artist, album_id, album, album_art_uri` (from `get_extended_metadata(item_id)["mediaMetadata"]["trackMetadata"]`, SOAP keys `artistId, artist, albumId, album, albumArtURI`; missing keys are `None`). Goes through `_call`.
- `SmapiProvider.links(ref) -> dict[str, Item | None]`: `{"album": Item|None, "artist": Item|None}`; refs `spotify:album:spotify:album:<id>`, `spotify:artist:spotify:artist:<id>`; `browsable=True`, artist `playable=False`. Non-track ref raises `NotSupported`.
- `SmapiProvider.artist(ref) -> tuple[Item, list[Item], list[Item]]`: (header, top songs, releases).
- `SmapiProvider.item(ref)` and `children(ref, cursor)` accept kind `album` (header via `SmapiService.album`; children page by 50 like shelves). `item` accepts `artist` (the header from `artist`).

SMAPI facts (checked live): top songs are `browse("spotify:artistTopTracks:<id>", 0, 10)`; releases are `browse("spotify:artist:<id>", index, 50)` (non-album entries are already filtered; the raw count says whether more pages exist: stop when `< 50` or at 200 releases). A release's subtitle is the artist name. The image comes from `search(name, ["artist"], 10)`, taking only the result whose id equals `spotify:artist:<id>`: add `"artist": "artists"` to `KIND_CATEGORY`. Name falls back to the first top song's subtitle before `" - "`.

- [ ] **Step 1: Failing tests** with a stub service (as in `test_music_smapi_provider.py`):
  - `test_links_from_track`: album ref `spotify:album:spotify:album:AL`, artist ref `spotify:artist:spotify:artist:AR`, titles from metadata.
  - `test_links_without_ids_are_none`; `test_links_rejects_album_ref` (`NotSupported`).
  - `test_artist_top_and_releases_paged`: 3 pages (raw 50, 50, 10) give all releases; `test_artist_release_cap`: endless pages stop at 200.
  - `test_artist_image_only_from_matching_id`: other-id search result gives `art_url is None`.
  - `test_artist_empty`: no tracks, no releases: header with empty lists, no error.
  - `test_album_children_pages`; `test_needs_link_becomes_auth_expired` for `links` and `artist` (use the existing `_guard`).
  - In `test_music_smapi.py`: `test_track_info_reads_extended_metadata`.
- [ ] **Step 2:** `cd server && uv run pytest -q tests/test_music_smapi_artist.py` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `uv run pytest -q && uv run ruff check` → PASS.
- [ ] **Step 5:** Commit `feat: album and artist data from the Sonos-linked Spotify`.

### Task 2: Routes, singles split, Spotify song refs

**Files:**
- Modify: `music/wiring.py`, `music/model.py`, `music/providers/{base,fake,sonos_local,spotify_sonos}.py`, `music/providers/spotify_web/provider.py`, `api/music_v2.py`, `docs/api.md`, the OpenAPI export
- Test: `server/tests/test_music_links.py` (new), `test_music_wiring.py`, `test_music_sonos_local.py`, `test_music_spotify_provider.py`

**Interfaces — Consumes:** Task 1. **Produces:**
- `Capability.LINKS = "links"`: on `SmapiProvider`; `SpotifySlot.capabilities` includes it when `smapi.status() == "connected"`.
- `Item.track_ref: str | None = None`, omitted from JSON when `None`. Set by `SonosLocalProvider` favourites and playlist entries whose URI is a Spotify track.
- `spotify_ref_for_uri` also accepts `x-sonosprog-spotify:` URIs.
- `SpotifyWebProvider.releases(ref) -> tuple[list[Item], list[Item]]`: (singles, albums) from `/v1/artists/{id}/albums` with `include_groups=single` and `=album`, all pages up to 200 each.
- `GET /api/v1/music/items/{ref}/links` → `{"album": Item|null, "artist": Item|null}` (declare above the bare `{ref:path}` route).
- `GET /api/v1/music/artists/{ref}` → `{"artist": Item, "top": [Item], "sections": [{"title": str, "items": [Item]}]}`. Sections are `Singles`, `Albums` when the web app is connected and `releases` succeeds with anything; else `Albums and singles`. Empty sections omitted. If the header has no `art_url` and the web app is connected, take it from `web.item(ref)` (a failure keeps the placeholder).
- `SpotifySlot`: `links`, `artist` always use `smapi`; `item`/`children` for `album` and `artist` refs use `smapi` when it is connected, else the active provider (remove `item` from `_DELEGATED`).
- `ProviderBase.links`/`artist` raise `NotSupported`. The fake provider implements both (album `a1`, artist `ar1`) and declares `LINKS`, so the app works with `ROOMENCORE_FAKE=1`.

- [ ] **Step 1: Failing tests:** both routes' JSON shape; sections with web connected, web not connected, and `releases` raising (falls back to `Albums and singles`); Apple ref → `not_supported`; expired link → `provider_auth_expired`; slot routing with web connected; `track_ref` on a Spotify entry and absent on an Apple one; `x-sonosprog-spotify:spotify%3atrack%3aX?sid=9&flags=8224&sn=2` → `spotify:track:spotify:track:X`.
- [ ] **Step 2:** Run them → FAIL.
- [ ] **Step 3:** Implement. In `docs/api.md` add both routes (shape, field table, curl example, errors), the `links` capability and `track_ref`. Regenerate: `uv run python -m roomencore.openapi_export`.
- [ ] **Step 4:** `uv run pytest -q && uv run ruff check` → PASS.
- [ ] **Step 5:** Commit `feat: links and artist routes`.

### Task 3: Artist page

**Files:**
- Create: `web/src/views/artist-view.ts`, `web/test/artist.test.ts`
- Modify: `packages/client/src/{api,music}.ts`, `web/src/app-root.ts`

**Interfaces — Produces:**
- `MusicLinks { album: MusicItem | null; artist: MusicItem | null }`, `ArtistPage { artist: MusicItem; top: MusicItem[]; sections: { title: string; items: MusicItem[] }[] }`, `Api.links(ref)`, `Api.artist(ref)`; `ProviderCapability` gains `"links"`; `MusicItem.track_ref?: string`.
- `<re-artist .api .item .group .actions>`: same events as `re-music-detail` (`back`, `toast`, `more` from rows) plus `open` for a release.
- `app-root.onOpen`: a `kind === "artist"` item with `provider === "spotify"` (or the fake provider with `links`) pushes `re-artist`; opening a release from it pushes `re-music-detail`, and Back returns to the artist (keep the one previous pushed page).

Layout follows `music-detail-view.ts`: round artist image with the same placeholder, name, then "Top songs" rows (`re-media-row`, play/next/end as there), then each section as release rows (`browsable`, tap opens). Loading failure: `Couldn't load this.` with `Try again`.

- [ ] **Step 1: Failing tests:** order of headings is `Top songs`, `Singles`, `Albums`; no `Top songs` heading when `top` is empty; failed load shows retry; tapping a release fires `open`; in `app-root.test.ts`, opening a Spotify artist shows `re-artist`, an Apple artist still `re-music-detail`, and Back from a release returns to the artist.
- [ ] **Step 2:** `cd web && npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` and the build's type check → PASS.
- [ ] **Step 5:** Commit `feat: artist page`.

### Task 4: Menu items

**Files:**
- Create: `web/src/spotify-ref.ts`
- Modify: `web/src/{player-menu,app-root}.ts`, `web/src/views/{item-menu,player-menu,now-playing,queue-view}.ts`, `docs/guides/web-app.md`, `docs/backlog.md`
- Test: `web/test/{player-menu,queue-view,app-root}.test.ts`, `web/test/spotify-ref.test.ts`

**Interfaces — Consumes:** Task 3. **Produces:**
- `spotifyTrackRef(x: { ref?: string; track_ref?: string; kind?: string; uri?: string }): string | null`: `track_ref`; else a `spotify:track:` ref; else a URI `x-sonos-spotify:` / `x-sonosprog-spotify:` carrying a track with `sid=9` → `spotify:track:spotify:track:<id>`.
- `MenuChoice` and `PlayerMenuId` gain `"album"` (label `View album`) and `"artist"` (`View artist`).
- `re-now-playing` and `re-queue` take `links: boolean` (default `false`, so cards show nothing). app-root sets it from the `spotify` provider's `links` capability.
- Both fire `view-links` with `{ ref: string, to: "album" | "artist" }`. app-root handles it and the item menu the same way: `api.links(ref)`, close sheets, pop-ups and Search's menu, push the page. A `null` target toasts `Spotify doesn't name that for this song`; a failure toasts `Couldn't load this. Try again.`, and `provider_auth_expired` asks to relink as elsewhere.

- [ ] **Step 1: Failing tests:** `spotifyTrackRef` cases (provider ref, `track_ref`, both URI forms, TV/Apple/radio → `null`); player menu rows present only with `links` and a Spotify track; the ref used is the one captured when the menu opened, even if the track changes; queue row menu shows both with `links`, neither without; item menu from a search row and a legacy favourite row; choosing from the full player closes it and shows the page.
- [ ] **Step 2:** `cd web && npm test` → FAIL.
- [ ] **Step 3:** Implement. Update `docs/guides/web-app.md` (menus, artist page, what's needed) and in `docs/backlog.md` replace the "Player menu" section with only the Radio line.
- [ ] **Step 4:** `npm test`, type check, `cd ../server && uv run pytest -q` → PASS.
- [ ] **Step 5:** Commit `feat: View album and View artist`.
