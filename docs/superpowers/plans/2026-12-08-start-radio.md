# Start Radio plan

**Spec:** docs/superpowers/specs/2026-12-08-artist-album-radio-design.md (Behaviour, slice 2).
**Constraints:** tests use fakes only; we never stream; docs in the same change; no numbered decisions; TDD.

## Task 1: Server
- `SmapiProvider.radio(ref) -> list[Item]`: tracks of `spotify:trackRadio:<id>` (one browse of 50, checked live), the seed first, no duplicates. `SpotifySlot.radio` always uses the Sonos link; other providers raise `NotSupported`; the fake implements it. Expired link → `provider_auth_expired`.
- `POST /api/v1/groups/{group_id}/radio` body `{"ref": "<track ref>"}`. Look everything up before touching the speaker: bad ref, non-Spotify ref or a radio with nothing but the seed changes nothing and returns an error.
- If the group's current queue track (playing or paused) is the seed: keep it playing, remove everything after it, append the rest. Earlier songs stay.
- Otherwise (another song, TV, station, empty queue): replace the queue with seed + radio and play from the top.
- Shuffle is turned off in both cases.
- Removing the tail needs one backend call for a range, not one per row. Follow how the play route runs speaker work, resolves targets, records history and publishes queue changes.
- Docs: `docs/api.md`, OpenAPI export.
- Tests must cover: both branches, paused, TV playing, seed on a queue row that is not current, empty radio, shuffle on, speaker failure part way.

## Task 2: Menus
- `Start Radio` in the song "…" menu (search, library, album, artist, legacy favourite rows), the queue row menu and the player menu. Same visibility as View album: `links` and a Spotify song; never on HA cards.
- No speaker chosen → the existing "Choose a speaker first". Success toast `Starting radio`; failure `Couldn't start the radio. Try again.`; expired link asks to relink as View album does.
- Player menu uses the song it was opened on.
- HA route policy (`custom_components/roomencore/policy.py`) allows the route for the same users who may play; `docs/integration.md` too.
- Docs: `docs/guides/web-app.md`; drop the Radio line from `docs/backlog.md`.
