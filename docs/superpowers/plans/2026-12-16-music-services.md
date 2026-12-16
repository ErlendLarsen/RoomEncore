# Any Sonos Music Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any service in the Sonos catalogue can be added to RoomEncore, browsed, searched and played.

**Architecture:** One `ServiceProvider` class, one instance per added service (provider id `s<service_id>`), on top of the existing `SmapiService`. Pure modules map results to `Item` and refs to Sonos URI + DIDL. A small manager stores which services are added and registers them in the `Registry`.

**Tech Stack:** Python, FastAPI, SoCo `MusicService`; Lit web app; Home Assistant integration policy.

**Spec:** `docs/superpowers/specs/2026-12-16-music-services-design.md`

## Global Constraints
- No code that branches on a service name. Apple Music (catalogue id 204) and Spotify (id 9) are never offered.
- Refs are `s<service_id>:<kind>:<service item id>`; the item id may contain colons.
- Tokens stay in the existing `TokenFile` (mode 600) and are never logged.
- Tests use fakes, never real speakers or real services. Real-speaker checks are manual, low volume, after the owner says yes.
- API under `/api/v1`, bearer token. Regenerate the API spec after route changes: `uv run python -m roomencore.openapi_export`.
- Public repo: no room or speaker names, models, `RINCON_` ids or personal setup in any tracked file.
- Server commands run in `server/`: `uv run pytest -q`, `uv run ruff check`. Web tests: the test script in `web/package.json`.
- Do not read `server/.venv`, `node_modules` or `web/dist`.
- If `feat/guided-https` has merged, rebase on `main` before starting.

## Review Focus
- A station must never be queued or added to a playlist (task 5).
- An expired or revoked sign-in shows "needs reconnecting" for that service only (task 3).
- A service that is down or returns junk must not break search, Home or the provider list (task 3).
- A ref from history or a scene still plays after a restart, when nothing is cached (task 3).
- A removed service's old refs fail with "not connected", not a 500 (task 4).

---

### Task 1: Playback spike (gate, manual)

**Files:** Create `spike/m7_services.py`, `docs/spikes/2026-12-16-music-service-playback.md`

Nothing after this is built until the findings are written. The script takes `--ip`, `--service`, `--item`, `--kind`; signs in through `begin_authentication`/`complete_authentication` with tokens in git-ignored `spike/.tokens/`.

- [ ] **Step 1: Ask the owner** which speaker to use and that playing is fine. Note its volume, set it to 10, restore afterwards.
- [ ] **Step 2: Try the candidate formats** (`q` = item id, `quote(id, safe="")` with lower-case escapes; `type` = service_id*256+7):

| Kind | URI | DIDL item id | DIDL class |
|---|---|---|---|
| station | `x-sonosapi-stream:{q}?sid={sid}&flags=8224&sn={sn}` | `10092020{q}` | `object.item.audioItem.audioBroadcast` |
| track/episode | `x-sonos-http:{q}{ext}?sid={sid}&flags=8224&sn={sn}` | `10032020{q}` | `object.item.audioItem.musicTrack` |
| album | `x-rincon-cpcontainer:1004206c{q}?sid={sid}&flags=8300&sn={sn}` | `1004206c{q}` | `object.container.album.musicAlbum` |

`ext`: `audio/mpeg` → `.mp3`, `audio/mp4` and `audio/aac` → `.mp4`, else empty.
`desc`: no-login `SA_RINCON{type}_`; sign-in `SA_RINCON{type}_X_#Svc{type}-0-Token`. Try `sn=0` first.
- [ ] **Step 3: Cover** a no-login station and podcast episode (NRK Radio), a no-login station (TuneIn), a station and episode on a sign-in service (TuneIn (New), owner signs in), an album or other playable folder if found (played from its ref alone, with no metadata lookup), whether artwork URLs load over `https`, and an episode added to a test Sonos playlist, played, then deleted.
- [ ] **Step 4: Record** per case: what played, the exact URI and DIDL that worked, the `sn` needed, and the keys `get_media_metadata(id)` returns for a station and an episode.
- [ ] **Step 5: Gate.** Stations or episodes fail → stop and report to the owner. Formats differ → update tasks 2 and 3 first.
- [ ] **Step 6: Commit** `docs: spike playback for generic music services`.

### Task 2: Items and play targets (pure)

**Files:** Create `server/src/roomencore/music/service_items.py`, `server/src/roomencore/music/service_targets.py`; Test `server/tests/test_music_service_items.py`, `server/tests/test_music_service_targets.py`

**Produces:**
- `to_item(raw: Any, provider_id: str) -> Item | None` (`raw` is a SoCo result: `.metadata` dict with `id`, `title`, `item_type`, `can_play`, nested `stream_metadata`/`track_metadata` objects with `.metadata`)
- `@dataclass(frozen=True) ServiceInfo(id: int, name: str, auth: str)` with `service_type -> int`, `anonymous -> bool`, `desc -> str`
- `target(info: ServiceInfo, kind: str, item_id: str, title: str, mime: str | None, account: ServiceAccount | None) -> PlayTarget`
- `ref_for_uri(info: ServiceInfo, uri: str) -> str | None`

**Spike results (override anything below that differs; see `docs/spikes/2026-12-16-music-service-playback.md`):**
- `track` with mime `application/vnd.apple.mpegurl`: `x-sonosapi-hls-static:{q}?sid={sid}&flags=8232&sn={sn}`, no extension, DIDL as for a track. Other tracks as in task 1.
- `sn` is `0` without an account.
- `ref_for_uri` matches `sid` and these schemes: `x-sonosapi-stream`, `x-sonosapi-hls` → `station`; `x-sonosapi-hls-static`, `x-sonosapi-rtrecent`, `x-sonos-http` (strip `.mp3`/`.mp4`) → `track`; `x-rincon-cpcontainer` with `1004206c`/`1006206c` → `album`/`playlist`. The speaker rewrites `flags` and `sn`, so ignore them.
- `ServiceInfo` lives in `service_items.py`.
- Add tests: an HLS episode target and its round trip; `x-sonosapi-rtrecent:x?sid=277&flags=24616&sn=8` → track ref.

Mapping: `stream` → `station` (playable); `track` → `track` (playable); `album`/`playlist` with `can_play` → same kind, playable and browsable; every other type → `shelf`, not playable, browsable. No `id` or title → `None`. Art: `album_art_uri`, else `logo`, with `http://` rewritten to `https://` (the art proxy only serves speaker URLs). Subtitle: `artist`, else `None`.

- [ ] **Step 1: Failing tests**

```python
INFO = ServiceInfo(277, "Radio", "Anonymous")

def test_station_target_plays_as_stream():
    t = target(INFO, "station", "live:p3", "P3", None, None)
    assert t.uri == "x-sonosapi-stream:live%3ap3?sid=277&flags=8224&sn=0"
    assert t.how == "set_uri"
    assert "SA_RINCON70919_<" in t.metadata

def test_episode_uri_round_trips_to_ref():
    t = target(INFO, "track", "podcast:a:b", "E", "audio/mpeg", None)
    assert t.how == "enqueue" and ".mp3?sid=277" in t.uri
    assert ref_for_uri(INFO, t.uri) == "s277:track:podcast:a:b"

def test_account_supplies_sn_and_desc():
    t = target(INFO, "station", "x", "X", None, ServiceAccount(277, 3, "SA_acc"))
    assert "&sn=3" in t.uri and "SA_acc" in t.metadata

def test_folder_is_browsable_not_playable():
    i = to_item(raw("container", id="live", title="Channels"), "s277")
    assert (i.kind, i.playable, i.browsable) == ("shelf", False, True)
```
Also: other service's `sid` → `None`; a title with `<&` is escaped in DIDL; `shelf` kind in `target` raises `NotSupported`; album URI uses `1004206c`, playlist `1006206c`.
- [ ] **Step 2:** `uv run pytest tests/test_music_service_items.py tests/test_music_service_targets.py -q` → FAIL (import).
- [ ] **Step 3:** Implement both modules with the formats confirmed in the spike.
- [ ] **Step 4:** Same command → PASS; `uv run ruff check`.
- [ ] **Step 5:** Commit `feat: map generic service items and play targets`.

### Task 3: ServiceProvider

**Files:** Create `server/src/roomencore/music/providers/service_provider.py`; Modify `server/src/roomencore/music/smapi.py`; Test `server/tests/test_music_service_provider.py`, `server/tests/test_music_smapi.py`

**Consumes:** task 2.
**Produces:**
- `SmapiService(..., anonymous: bool = False)`; `async call(fn: Callable[[Any], Any]) -> Any` (public form of `_call`). Anonymous: `linked()` is `True` and `call` needs no token.
- `ServiceProvider(info: ServiceInfo, service: SmapiService, accounts: SonosAccounts)` extending `ProviderBase`: `id = f"s{info.id}"`, `capabilities = {SEARCH, LIBRARY}`, `library_kinds = ["browse"]`, attribute `service_id: int`, and `ref_for_uri(uri)` calling task 2's `ref_for_uri`.

Behaviour: `status()` never touches the network: anonymous is `connected`; else `needs_reconnect` if `_expired` (check this first, as an auth fault drops the token), else `connected` or `not_connected` from `TokenFile.has_service(str(info.id))`. `library("browse", cursor)` and `children(ref, cursor)` page `get_metadata` by 50 (`root` for browse). `search` asks every category in `available_search_categories` at once, a failing one is skipped, and groups by section: `station`, `track`, `album`, `playlist`; `shelf` items go in the `playlist` section; only requested sections are returned, at most `limit` each. Items seen are cached (ref → title, mime; bounded at 2000). For `album` and `playlist`, `sonos_target` needs no lookup (title from the cache, else empty) and `item(ref)` falls back to a header built from the ref. For `track` and `station` both use the cache, else `get_media_metadata`. `connect`/`complete`/`disconnect` as in `SmapiProvider`; `connect` on an anonymous service returns `{"step": "done"}`.

- [ ] **Step 1: Failing tests** with a fake SoCo service passed through `SmapiService(factory=...)`:

```python
async def test_anonymous_browses_without_token(provider):
    page = await provider.library("browse")
    assert [i.title for i in page.items] == ["Channels"]

async def test_target_after_restart_reads_metadata(provider):
    t = await provider.sonos_target("s277:station:live:p3")
    assert t.how == "set_uri" and "P3" in t.metadata

async def test_search_puts_folders_under_playlists(provider):
    pages = await provider.search("x", ["station", "playlist"], 10)
    assert [i.kind for i in pages["playlist"].items] == ["shelf"]

async def test_auth_fault_needs_reconnect(linked_provider):
    with pytest.raises(ProviderAuthExpired):
        await linked_provider.library("browse")
    assert linked_provider.status() == "needs_reconnect"
```
Also: one failing category still returns the others; a service that raises on construction gives `status()` without raising; `search_all` with one raising provider still returns the other group. Also: add now playing from outside RoomEncore → `ref_for_uri` gives a service ref.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `uv run pytest -q` → PASS.
- [ ] **Step 5:** Commit `feat: generic provider for Sonos music services`.

### Task 4: Catalogue, add/remove and API

**Files:** Create `server/src/roomencore/music/catalog.py`, `server/src/roomencore/api/services.py`, `docs/guides/music-services.md`; Modify `__main__.py` (build the catalogue, shelf, `TokenFile` and `SonosAccounts` there, real and fake), `music/connect.py`, `music/wiring.py`, `music/sonos_accounts.py`, `music/fake.py`, `app.py`, `api/music_v2.py`, `api/party.py`, `custom_components/roomencore/policy.py`, `docs/api.md`, `docs/README.md`; Test `server/tests/test_rest_services.py`, `integration-tests/tests/test_policy.py`

**Consumes:** `ServiceProvider`, `ServiceInfo`.
**Produces:**
- `Catalogue` protocol: `all() -> list[ServiceInfo]`, `provider(info) -> ServiceProvider`. Real one uses `MusicService.get_all_music_services_names()` and `get_data_for_name(name)`; a fake one (two anonymous, one `AppLink`) serves `ROOMENCORE_FAKE=1` and tests.
- `ServiceShelf(catalogue, store: AccountStore, registry: Registry)`: `restore()`, `listing(seen: set[int]) -> list[dict]`, `add(sid: int) -> dict`, `remove(sid: int) -> None`. Stored under `AccountStore` key `"services"` as `{str(sid): {"name", "auth"}}`; `restore` needs no network.
- `SonosAccounts.seen_sids() -> set[int]` from favourites and recently played.
- `GET /music/catalog` → `[{"id": 277, "name": "...", "login": false, "added": false, "suggested": false}]`, suggested first, then by name, ids 9 and 204 left out, and only auth `Anonymous`, `DeviceLink` and `AppLink` offered.
- `POST /music/catalog/{sid}` → 201 provider row; adding twice is fine. `DELETE /music/catalog/{sid}` → 204, drops tokens. Unknown id → 404. (`GET /services` and `ApiClient.musicServices` already exist for the old linking sheet; leave them as they are.)
- Provider rows gain `"service_id": int` for these providers.

Party mode: `put_party` refuses a provider with a `service_id` (guests request songs only, and party mode stays as it is). Add that case to the tests, and check the HA party switch never picks one.

`ProviderFactory`: `connect`/`complete`/`disconnect` also accept a provider already in the registry that has no `build` entry. Home Assistant policy: listing for anyone; add, remove and link are admin, matching the existing `/music/accounts` rules in `policy.py`.

- [ ] **Step 1: Failing tests:** list; add then `GET /music/providers` shows `s…` with `service_id`; add an `AppLink` one, `connect` gives `open_url`, `complete` makes it `connected`; restart (new app, same data dir) keeps it; remove, then `GET /music/items/s<id>:station:x` → the not-connected error, not 500; unknown id → 404; offline speaker → listing still works with no suggestions; policy allows the three routes with the right admin flags.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** `uv run python -m roomencore.openapi_export`, then `uv run pytest -q` → PASS.
- [ ] **Step 5:** Docs: `api.md` with shapes, field table, curl examples, errors; the guide covers adding, signing in, what is not supported, and that playlists here are Sonos playlists.
- [ ] **Step 6:** Commit `feat: add and remove Sonos music services`.

### Task 5: Stations are play-only

**Files:** Modify `server/src/roomencore/music/playlist_edits.py`, `docs/api.md`; Test `server/tests/test_music_playlist_edits.py`

- [ ] **Step 1: Failing test:** adding a `station` ref to a Sonos playlist raises `NotSupported` and adds none of the refs in that request.
- [ ] **Step 2–4:** Run → FAIL, check `parse_ref(ref)[1]` in `PlaylistEditor.add` (no provider branching), `uv run pytest -q` → PASS. Note the refusal in `docs/api.md`.
- [ ] **Step 5:** Commit `fix: keep stations out of playlists`.

### Task 6: Web app

**Files:** Create `web/src/views/add-service-sheet.ts`, `web/test/add-service-sheet.test.ts`; Modify `packages/client/src/` (client + `music.ts`), `web/src/views/accounts-view.ts`, `views/library-view.ts`, `views/media-row.ts`, `views/item-menu.ts`, `views/music-detail-view.ts`, `app-root.ts`, `docs/guides/web-app.md`; Test `web/test/accounts.test.ts`, `library.test.ts`, `open-albums.test.ts`

**Consumes:** the task 4 routes.
**Produces:** `ApiClient.services()`, `addService(id: number)`, `removeService(id: number)`; `MusicProvider.service_id?: number`; `<re-add-service>` with a search field, suggestions first, one Add button per row.

- [ ] **Step 1: Failing tests:**
  - sheet filters by name and calls `addService(id)`; a `login` service then calls `connect("s<id>", {})`, opens the tab inside the tap (as `spotifyStart` does) and shows "Done, I've logged in", which calls `completeConnect`
  - accounts row with `service_id` shows Remove, and Connect or Reconnect when not connected; non-admins see neither
  - library tab for a service shows chip "Browse" (hide the chip when it is the only kind) and folder rows
  - a non-playable row has no ⋯ button and no swipe; a `station` has Play now only: in the ⋯ menu, with no swipe in `media-row.ts`, and no Play next or Add to queue in `music-detail-view.ts`
  - a `shelf` page loads all pages (same `MAX_PAGES` stop as albums); a folder page has no playlist note
  - a removed or added service bumps `rev` so library and search reload
- [ ] **Step 2–4:** Run → FAIL, implement, run → PASS.
- [ ] **Step 5:** Check it in the browser with `ROOMENCORE_FAKE=1`, phone and desktop widths, light and dark. Update `docs/guides/web-app.md`.
- [ ] **Step 6:** Commit `feat: add and browse Sonos services in the web app`.

### Task 7: Real-speaker check (manual)

- [ ] With the owner's yes, low volume: add a no-login service and a sign-in one; browse, search, play a station and an episode, add the episode to a Sonos playlist, remove the service.
- [ ] Check the same in the Home Assistant panel, including as a non-admin.
- [ ] Note what did not work in the PR description.
