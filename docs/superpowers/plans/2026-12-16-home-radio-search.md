# Home sections you manage, and better search

Follows `2026-12-16-music-services.md`. Approved in conversation; no per-service code.

**Home:** *Recently played* (all services, music included; exists as the history section), a **Radio** section the user manages (stations from any service), and a section per service holding what the user put there (shows, stations, episodes).

## Global Constraints
- No code that branches on a service name.
- Server in `server/`: `uv run pytest -q`, `uv run ruff check`; regenerate the API spec with `uv run python -m roomencore.openapi_export`. Web tests and typecheck: scripts in `web/package.json`. Integration tests in `integration-tests/`.
- API under `/api/v1`, bearer token. Docs (`docs/api.md`, guides) change with behaviour.
- Public repo: nothing personal. Do not read `.venv`, `node_modules`, `web/dist`. Never contact real speakers or services; do not touch a server already listening on port 8584.

### Task 1: Search and paging (server)
Files: `music/providers/service_provider.py`, `music/service_items.py`, `api/music.py` or `api/music_v2.py` (`SEARCH_KINDS`), `music/search.py` if needed, tests, `docs/api.md`.
- Added-service folders come back in a new search section `"shelf"` (not `playlist`); `shelf` is a search kind. Other providers must ignore it without error (test Apple, Spotify, fake).
- Section order in the response: `station`, `shelf`, `track`, `album`, `artist`, `playlist`.
- Within each section of a service: exact title, then title starts with the query, then contains it, then the rest; stable, case-insensitive; rank before cutting to `limit`.
- A category whose results are only folders, at most 3 of them, is replaced by those folders' contents (one level, concurrent); if that fails or is empty, keep the folders.
- `to_item`: no subtitle when it equals the title.
- Paging: when a service gives no total and a page has fewer than 50 items, ask for the next page once and return a cursor only if it has new items (no "Show more" that loads nothing). A failing peek means no cursor.

### Task 2: Pinned lists (server, HA)
Files: create `music/pins.py`; `music/home_layout.py`, `music/home.py`, `api/home_settings.py` (or the module serving `/settings/home`), `custom_components/roomencore/policy.py`, tests, `docs/api.md`.
- Lists are keyed `radio` or a provider id. Stored with the other settings, shared by the household. Each entry is an item snapshot (`ref, kind, title, subtitle, art_url, playable, browsable, provider`), so Home renders without asking any service.
- `GET /settings/home/pins` → `{"lists": {"radio": [item], ...}}`. `PUT /settings/home/pins/{list}` `{"items": [item]}` replaces the list (add, remove, reorder). At most 50; no duplicate refs; `radio` takes only `station` items; a provider list only that provider's refs; unknown list → 404. HA policy: same admin rule as `PUT /settings/home`.
- New section kind `pins`: `{"kind":"pins","provider":"roomencore"}` is titled `Radio`; `{"kind":"pins","provider":"<id>"}` is titled with the service name. Offered in Home options for every provider except `sonos`. The default layout shows non-empty lists, after `recent`. When a list goes from empty to non-empty and a custom layout lacks its section, append it.
- Items of a removed service are left out of Home (kept in storage); a signed-out service's pins still show.
- Check that a played station or episode from an added service appears in the history `recent` shelf with its title and art (history recorder and `local_shelves`), also when the speaker reports a rewritten address; fix it if not, with a test. A station started through RoomEncore counts even if the speaker then reports a raw stream address.

### Task 3: Web app
Files: `packages/client`, `web/src` (search view and model, item menu, media row, music detail, shelf, home editor, app-root), tests, `docs/guides/web-app.md`.
- Search chips: All, Radio, Shows, Songs, Albums, Playlists (`station, shelf, track, album, playlist`). "All" shows at most 5 per section per service; a chip shows all.
- ⋯ menu: a station offers `Add to Radio` and `Add to <service> section`; a show/folder or episode offers `Add to <service> section`; already there → `Remove from …`. Folder rows get the ⋯ button back, with only these rows. A folder page has an `Add to Home` button.
- Home shows the pins shelves: tap a station plays it, tap a folder opens it.
- Edit Home: each pins section can be shown, hidden, ordered as other sections, and has a list of its items with move up, move down, remove.
- Admin-only where Edit Home is (`canEdit`): hide the add and remove choices otherwise. Works in the HA card.
- A failed save says so and leaves the list as it was.
