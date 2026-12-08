# Apple Music View album / View artist / Start Radio

**Spec:** docs/superpowers/specs/2026-12-08-artist-album-radio-design.md (section "Apple Music")
**Rules:** TDD (failing test first), tests use fakes only, small single-purpose files, docs in the same change.

## Task 1: server (server/, docs/)
- `providers/apple/client.py`: an empty user token sends no `Music-User-Token` header; 401 on that anonymous client is `ServiceError`, not `ProviderAuthExpired`.
- `providers/apple/provider.py`:
  - `AppleProvider(accounts, sonos_accounts, client_factory, country: Callable[[], str] = lambda: "us")`; storefront = account's, else `country()`.
  - Paths under `/v1/catalog/` work without a user token (so `item`, `children`, `sonos_target` work for catalog ids); `/v1/me/` still raises `ProviderNotConnected`.
  - `capabilities`: `{LINKS}` when not_connected, else all.
  - `links(ref)` -> `{"album": Item|None, "artist": Item|None}` from `songs/{id}?include=albums,artists` (first of each). Non-track or `i.` id: `NotSupported`.
  - `artist_sections(ref)` -> `(head, top[:10], [("Singles", [...]), ("Albums", [...])])` from `artists/{id}?views=top-songs,singles,full-albums`, following each release view's `next` up to 100 items. Non-artist or `r.` id: `NotSupported`. Put the parsing in a new `providers/apple/catalog.py` if provider.py grows much.
  - `radio(ref)` -> `[station Item]` from `songs/{id}?include=station`; `[]` if none.
- `music/artist_page.py`: use `provider.artist_sections` when present; empty sections are dropped as now.
- `music/radio.py`: if `radio()` returns a single item of kind `station`, return `await play_ref(backend, store, registry, group_id, station.ref, "play_now")`; the queue is not cleared or edited, play modes untouched.
- `music/wiring.py` `real_build(..., country)` and `__main__.py`: country = UI setting (`app.state.settings_store.country()`), else the existing `_country(settings)` value (resolve it once, share with `AppleCatalog`).
- Docs: `docs/api.md` (links, artists, radio: Apple behaviour and errors; provider capabilities), `docs/guides/web-app.md`.
- Tests: extend `test_music_apple_provider.py` (fake aiohttp Api; add an anonymous case), `test_radio.py` (station path leaves queue alone), `test_music_links.py` (apple artist sections through the API).

## Task 2: web (web/)
- Replace `src/spotify-ref.ts` with `src/song-ref.ts`: keep `ViewLinks`; `songRef(x, links: string[]): string | null` returns a Spotify or Apple catalog track ref only if its provider id is in `links`.
  - Apple: `apple:track:<digits>` ref or track_ref; uri `x-sonos-http:song%3a<digits>.mp4?...sid=204` or `x-sonosapi-hls-static:song%3a<digits>?...sid=204` (either case of %3a). Library ids (`i.`) and `librarytrack` uris: null.
- The `links: boolean` property in app-root, now-playing, queue-view (and player-menu's caller) becomes `links: string[]` = ids of providers whose capabilities include `links` (status not checked: Apple works signed out). Keep a stable array reference between renders.
- app-root "doesn't name that for this song" toast names the ref's service ("Apple Music" or "Spotify"). Fix comments that say "Spotify only".
- `views/artist-view.ts` `hasArtistPage`: false for `apple:artist:r.` refs.
- Tests: rename/extend `test/spotify-ref.test.ts`; app-root, queue-view, player-menu tests cover an Apple row with and without `apple` in links.

## Review focus
- Signed-out Apple: View album opens the album, its songs play, no Save / Add-to-playlist offered.
- Apple song with Spotify not linked (and the reverse): only the linked service's songs get the items.
- Library-only Apple song: no items.
- Station radio while the queue plays: queue contents unchanged.
