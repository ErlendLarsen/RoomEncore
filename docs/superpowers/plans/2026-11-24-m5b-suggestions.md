# M5b Play History and Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record what is played in the local SQLite file and turn it into "Recently played" and "Usually played now" lists (REST, Home shelves, HA actions), with an off switch and a clear button.

**Architecture:** A new `roomencore.history` package holds a store (SQLite table `plays`), a pure `suggest()` scorer, and a `HistoryRecorder` task that subscribes to `StateStore` events. `api/history.py` exposes the lists, `/music/home` prepends two shelves, the client/web get a toggle and clear button, and the HA integration gets two response-returning actions.

**Tech Stack:** Python 3.12, FastAPI, SQLite (`db.MIGRATIONS`), pytest + FakeBackend; TypeScript/Lit (`packages/client`, `web`, vitest); HA custom component (pytest-homeassistant).

**Spec:** `docs/superpowers/specs/2026-11-24-m5b-suggestions-design.md`

## Global Constraints

- API under `/api/v1`, bearer token on every route except `/health`. Volumes 0–100, positions 0-based (unchanged).
- Tests use `FakeBackend`, never real speakers. TDD: failing test first. Keep files small and single-purpose.
- `db.MIGRATIONS` is append-only; never edit an existing entry.
- Retention: 180 days and at most 20,000 rows. Prune at startup and at most once an hour on insert.
- External track recorded after 30 s of playing; session closes after 15 min not playing; debounce same ref+group within 30 min; album collapse window 2 h.
- Suggest: last 90 days; ±60 min → 1.0, ±120 min → 0.5, else 0; same day type 1.0 else 0.4; recency `exp(-age_days/30)`; at least 2 distinct local dates.
- Home shelves: "Usually played now" then "Recently played", provider `roomencore`, up to 12 items each, omitted when empty, before provider shelves.
- `limit` query params are 1–50. Settings editing is admin-only in the HA policy.
- Name is RoomEncore / `roomencore`; "Sonos" only descriptively.

## Review Focus

1. History store raises (locked DB, corrupt row) → `/music/home` still returns provider shelves and playback is unaffected.
2. Provider `item()` lookup hangs or raises inside the recorder → the event loop keeps running (5 s timeout, background task) and the play is recorded from fallback data.
3. A group whose `track` is `None` or whose `track.uri` is empty (line-in, TV) → no pending timer, no row, no crash.
4. A play row whose provider was since removed (ref no longer resolvable) → still listed; the API never calls providers to render history.
5. Server restart with recording off → the setting persists and nothing is recorded after restart.

Each line has a test in the owning task (Tasks 7, 5, 5, 6, 1 respectively).

---

### Task 1: History setting in `SettingsStore` and the settings API

**Files:**
- Modify: `server/src/roomencore/settings/store.py`
- Modify: `server/src/roomencore/api/settings.py`
- Test: `server/tests/test_settings_store.py`, `server/tests/test_rest_settings.py`

**Interfaces:**
- Produces: `SettingsStore.history_enabled() -> bool` (default `True`), `SettingsStore.set_history_enabled(enabled: bool) -> None`. `GET /settings` gains `"history_enabled": bool`. `PUT /settings/history {"enabled": bool}` → 200 with the full settings JSON, emits `store.settings_changed()`.

- [ ] **Step 1: Write failing tests**

```python
# test_settings_store.py
def test_history_enabled_default_and_round_trip(tmp_path):
    s = SettingsStore(open_db(tmp_path / "x.db"))
    assert s.history_enabled() is True
    s.set_history_enabled(False)
    assert SettingsStore(s._conn).history_enabled() is False  # persisted

# test_rest_settings.py
def test_empty_settings(client):  # update the existing test
    assert client.get(URL).json() == {"location": None, "country": None, "history_enabled": True}

def test_history_toggle(client):
    r = client.put(f"{URL}/history", json={"enabled": False})
    assert r.status_code == 200 and r.json()["history_enabled"] is False
    assert client.get(URL).json()["history_enabled"] is False

def test_history_toggle_needs_bool(client):
    assert client.put(f"{URL}/history", json={"enabled": "nope"}).status_code in (400, 422)
```
(Use whatever constructor `test_settings_store.py` already uses for the store.)

- [ ] **Step 2:** Run `cd server && uv run pytest -q tests/test_settings_store.py tests/test_rest_settings.py` — expect FAIL.
- [ ] **Step 3:** Implement with `_get("history_enabled")`/`_put(...)`; `_get` returning None means True. Add a pydantic body model `HistoryBody(enabled: StrictBool)` and an async handler mirroring `put_country`.
- [ ] **Step 4:** Run the same tests — PASS. Run full `uv run pytest -q` — fix any other test asserting the exact settings JSON.
- [ ] **Step 5:** Commit `feat(server): history_enabled setting`.

### Task 2: `plays` table and `HistoryStore`

**Files:**
- Modify: `server/src/roomencore/db.py` (append two migrations)
- Create: `server/src/roomencore/history/__init__.py` (empty), `server/src/roomencore/history/store.py`
- Test: `server/tests/test_history_store.py`

**Interfaces:**
- Produces (in `history/store.py`):

```python
@dataclass(frozen=True)
class Play:
    at: float            # unix seconds, UTC
    ref: str
    kind: str
    title: str
    provider: str
    group_id: str
    rooms: tuple[str, ...]   # room ids
    origin: str          # "roomencore" | "external"
    subtitle: str | None = None
    art_url: str | None = None
    context: str | None = None   # "album\x1fartist" for external plays
    def to_item(self) -> Item: ...  # music.model.Item(ref, kind, title, subtitle, art_url, provider=provider)

RETENTION_S = 180 * 86400
MAX_ROWS = 20_000

class HistoryStore:
    def __init__(self, conn: sqlite3.Connection, clock: Callable[[], float] = time.time): ...
    def add(self, play: Play) -> None          # inserts; prunes if >= 3600 s since last prune
    def recent(self, limit: int, room_id: str | None = None) -> list[Play]   # distinct by ref, newest first
    def plays_since(self, ts: float) -> list[Play]   # oldest first
    def latest(self, group_id: str, origin: str | None = None) -> Play | None
    def latest_for(self, ref: str, group_id: str) -> Play | None
    def clear(self) -> None
    def prune(self, now: float) -> int         # rows deleted
```

- Migrations: the `CREATE TABLE plays (...)` SQL exactly as in the spec, then `CREATE INDEX plays_at ON plays(at)`. `rooms` stored as `json.dumps(list(rooms))`.

- [ ] **Step 1: Write failing tests** — `test_add_and_recent_distinct_newest_first` (3 plays, two share a ref → 2 results, the newer row of the shared ref wins and decides order), `test_recent_room_filter` (only plays whose rooms include `"RINCON_B"`), `test_recent_limit`, `test_prune_by_age` (row at `now - 181 days` removed, `now - 179 days` kept), `test_prune_by_count` (monkeypatch `MAX_ROWS = 3`, add 5 → 3 newest remain), `test_add_prunes_at_most_hourly` (fake clock: add at t, t+10 → prune ran once; at t+3601 → runs again), `test_clear`, `test_latest_and_latest_for`, `test_play_to_item` (fields map onto `Item`).
- [ ] **Step 2:** Run `uv run pytest -q tests/test_history_store.py` — FAIL.
- [ ] **Step 3:** Implement. Writes use `with self._conn:` like `AutomationStore`. `recent` does the distinct in SQL (`GROUP BY ref` with `MAX(at)`, or a window function) or in Python over the newest `limit*10` rows — either is fine; must be correct for the tests. Count prune deletes all but the newest `MAX_ROWS` by `at`.
- [ ] **Step 4:** Tests PASS; full suite PASS.
- [ ] **Step 5:** Commit `feat(server): plays table and HistoryStore`.

### Task 3: `suggest()` scorer

**Files:**
- Create: `server/src/roomencore/history/suggest.py`
- Test: `server/tests/test_history_suggest.py`

**Interfaces:**
- Consumes: `Play` (Task 2).
- Produces: `@dataclass(frozen=True) class Suggestion: play: Play; score: float` (play = newest row for that ref) and `suggest(plays: Iterable[Play], now: float, tz: tzinfo, limit: int, room_id: str | None = None, exclude_refs: Collection[str] = ()) -> list[Suggestion]`.

Algorithm (not determined by the signature):
```
window = plays with now - 90d <= at <= now, and room_id in rooms if room_id
local_now = datetime.fromtimestamp(now, tz); now_min = h*60+m; now_weekend = weekday() >= 5
for p: lt = datetime.fromtimestamp(p.at, tz); d = abs(lt_min - now_min); d = min(d, 1440 - d)
       tod = 1.0 if d <= 60 else 0.5 if d <= 120 else skip
       day = 1.0 if (lt.weekday() >= 5) == now_weekend else 0.4
       rec = exp(-(now - p.at) / 86400 / 30)
       score[ref] += tod*day*rec; dates[ref].add(lt.date()); newest[ref] = max by at
keep refs with len(dates) >= 2 and ref not in exclude_refs
sort by (-score, -newest.at); take limit
```

- [ ] **Step 1: Write failing tests** (build plays with a helper `_p(ref, local_dt, rooms=("R1",))` that converts an aware datetime to `at`). Use `tz = ZoneInfo("Europe/Oslo")` and `now` = a Wednesday 08:00 Oslo.
  - `test_needs_two_distinct_days` — same ref played twice on one day at 08:00 → `[]`; add one on another day → 1 result.
  - `test_time_window_weights` — ref A at 08:30 on two days, ref B at 09:45 on two days, ref C at 11:00 on two days → A before B, C absent; B's score ≈ half of A's (same days).
  - `test_wraps_midnight` — `now` 23:30; plays at 00:15 on two days are included with weight 1.0.
  - `test_weekday_beats_weekend` — same times, A on two weekdays, B on two weekend days → A first, `B.score ≈ 0.4 * A.score` (equal ages).
  - `test_older_than_90_days_ignored`.
  - `test_exclude_refs`, `test_room_filter`, `test_limit`.
  - `test_timezone_conversion` — plays at 07:00 UTC in winter (= 08:00 Oslo) match `now` 08:00 Oslo at weight 1.0; with `tz=timezone.utc` and `now` 08:00 UTC they are 60 min away and still 1.0, but 07:00 UTC plays vs `now` 10:00 Oslo → 0.
  - `test_display_from_newest_row` — two rows same ref, different titles → suggestion's `play.title` is the newer.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(server): suggestion scorer`.

### Task 4: Richer `SourceStarted` and the favourite ref

**Files:**
- Modify: `server/src/roomencore/state.py` (`SourceStarted`, `StateStore.source_started`)
- Modify: `server/src/roomencore/music/play.py:36`, `server/src/roomencore/scenes/player.py:31,35`, `server/src/roomencore/automations/actions/playback.py:32`
- Modify: `server/src/roomencore/music/providers/sonos_local.py`
- Test: `server/tests/test_state.py`, `server/tests/test_play_source_started.py`, `server/tests/test_scene_player.py`, `server/tests/test_music_sonos_local.py`

**Interfaces:**
- Produces: `SourceStarted(group_id, item_id: str | None, uri: str, title: str | None = None, art_url: str | None = None)`; `StateStore.source_started(group_id, item_id, uri, title=None, art_url=None)`. `async SonosLocalProvider.favourite_ref(fid: str) -> str | None` — returns `self._fav_item(m).ref` for the favourite whose id is `fid` (e.g. `"FV:2/14"`), else `None`; never raises for an unknown id.
- Call sites: scenes and automations pass `source.title`/`source.art_url` (`item.title`/`item.art_url`); `music/play.py` passes the resolved item's title/art if it has them in hand, else nothing.

- [ ] **Step 1: Write failing tests** — `test_source_started_carries_title` (state event has title/art_url), extend the scene player and play tests to assert the event's `title`, and `test_favourite_ref` in the sonos-local test file: known fid → same ref string the favourites listing gives for it; unknown fid → `None`.
- [ ] **Step 2:** Run those files — FAIL.
- [ ] **Step 3:** Implement. Keep the new fields optional so other emitters stay valid.
- [ ] **Step 4:** Those files PASS; full suite PASS.
- [ ] **Step 5:** Commit `feat(server): SourceStarted carries title; favourite_ref`.

### Task 5: `HistoryRecorder`

**Files:**
- Create: `server/src/roomencore/history/recorder.py`
- Modify: `server/src/roomencore/app.py` (create `HistoryStore`, recorder; start after `backend.start`, stop before `backend.stop`; `app.state.history = HistoryStore(db)`; `history.prune(time.time())` at startup)
- Test: `server/tests/test_history_recorder.py`

**Interfaces:**
- Consumes: `HistoryStore`, `Play` (Task 2); `SettingsStore.history_enabled()` (Task 1); `SourceStarted` fields and `favourite_ref` (Task 4); `Registry.for_ref(ref).item(ref)`, `Registry.ref_for_uri(uri)`, `Registry.peek("sonos")`; `music.model.parse_ref`.
- Produces:

```python
TRACK_MIN_S = 30; SESSION_IDLE_S = 15 * 60; DEBOUNCE_S = 30 * 60; ALBUM_WINDOW_S = 2 * 3600; LOOKUP_TIMEOUT_S = 5

class HistoryRecorder:
    def __init__(self, state: StateStore, history: HistoryStore, settings: SettingsStore,
                 registry: Registry, clock: Callable[[], float] = time.time): ...
    async def start(self) -> None   # spawns the subscribe loop task
    async def stop(self) -> None    # cancels it and any pending timers/lookups
    async def handle(self, event) -> None   # one event; tests may call it directly
    async def tick(self) -> None    # fires due 30 s timers and idle-session closes using clock(); the loop calls it every 5 s
```

Behaviour (spec §Recording): `handle` ignores everything when `settings.history_enabled()` is False. `SourceStarted` → resolve ref (parse_ref → `favourite_ref` for ids starting `FV:` via `registry.peek("sonos")` → `ref_for_uri` → drop), open session for the group, and record in a background task: `item()` with `asyncio.wait_for(..., LOOKUP_TIMEOUT_S)`; on any exception fall back to the event's title/art (kind from `parse_ref(ref)`; title falls back to the ref's id if nothing else). `StateChanged` → for each group: playing and `track.uri` changed → pending timer at `clock() + 30`; not playing → cancel pending, mark idle-since; idle ≥ 15 min closes the session. Due timer with no session → `ref_for_uri(track.uri)`, None → drop; album collapse against `history.latest(group_id, "external")` with `context == f"{album}\x1f{artist}"` and age < 2 h → skip; else record with origin `external`, display from `item()` or the `Track`. Every insert checks debounce via `history.latest_for(ref, group_id)` (< 30 min → skip). `rooms` = the group's `member_ids`. Any exception inside the recorder is logged and swallowed.

- [ ] **Step 1: Write failing tests** with a fake clock, a real `StateStore` + `FakeBackend` household or hand-built `Group`/`Track` states, an in-memory `HistoryStore`, and a stub registry (`ref_for_uri` dict, `for_ref` → stub provider whose `item` returns an `Item` or raises / sleeps):
  - `test_source_started_recorded_as_container` (origin `roomencore`, rooms are ids)
  - `test_session_suppresses_tracks` (SourceStarted then track changes + 31 s → still 1 row)
  - `test_session_closes_after_15_min_idle` (then an external track after 30 s is recorded)
  - `test_external_track_after_30s` / `test_skip_before_30s_not_recorded`
  - `test_debounce_same_ref_group` (two SourceStarted 10 min apart → 1 row; 31 min apart → 2)
  - `test_album_collapse` (three tracks same album/artist → 1 row; a track from another album → new row)
  - `test_unresolvable_ref_dropped`
  - `test_favourite_id_maps_to_library_ref` (item_id `"FV:2/14"` → stored ref equals `favourite_ref` result)
  - `test_item_lookup_failure_uses_fallback` (provider raises `NotSupported` → row titled from event)
  - `test_item_lookup_hang_times_out` (provider sleeps 60 s; with `LOOKUP_TIMEOUT_S` monkeypatched to 0.05 → row with fallback title, test finishes fast) — Review Focus 2
  - `test_track_none_or_empty_uri_ignored` — Review Focus 3
  - `test_disabled_records_nothing`
  - `test_app_lifespan_starts_recorder` (via the `client` fixture: `app.state.history` exists; a `POST` play through the fake path produces a row after awaiting) — keep it light; skip if the fake path makes it awkward and cover wiring in Task 6's API test instead.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement `recorder.py`; wire into `app.py` (recorder only when a backend exists, like the engine).
- [ ] **Step 4:** PASS; full suite PASS; `uv run ruff check` clean.
- [ ] **Step 5:** Commit `feat(server): play history recorder`.

### Task 6: History REST API

**Files:**
- Create: `server/src/roomencore/api/history.py`
- Modify: `server/src/roomencore/app.py` (include router into `protected`)
- Test: `server/tests/test_rest_history.py`

**Interfaces:**
- Consumes: `app.state.history`, `suggest`, `settings.location.tz(settings_store)`, `app.state.store` (current state for exclude refs).
- Produces: `GET /history/recent?limit=20&room_id=` → `{"items": [item.to_json() | {"played_at": iso8601 UTC with "Z" or "+00:00", "rooms": [ids]}]}`; `GET /suggestions?limit=10&room_id=` → `{"items": [item.to_json() | {"score": float rounded to 3}]}`; `DELETE /history` → 204. `limit` validated `Query(ge=1, le=50)` → 422 out of range. Exclude refs = `ref_for_uri(track.uri)` for playing groups (filtered to the group containing `room_id` when given); skip when it returns None.

- [ ] **Step 1: Write failing tests** — seed rows straight into `app.state.history` through the `client` fixture: `test_recent_shape`, `test_recent_limit_bounds` (0 and 51 → 422), `test_recent_room_filter`, `test_suggestions_shape_and_score`, `test_suggestions_exclude_now_playing` (stub `ref_for_uri` or seed a ref the fake registry maps), `test_delete_history_204_and_empty`, `test_requires_token` (no header → 401 on all three), `test_rows_for_removed_provider_still_listed` (ref with provider `"gone"` appears in recent) — Review Focus 4.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement; handlers async (shared SQLite on the loop).
- [ ] **Step 4:** PASS; full suite PASS.
- [ ] **Step 5:** Commit `feat(server): history and suggestions API`.

### Task 7: Home shelves

**Files:**
- Modify: `server/src/roomencore/api/music_v2.py` (the `/music/home` handler) — or a small helper `server/src/roomencore/history/shelves.py` with `local_shelves(history, settings_store, state, registry, now) -> list[Shelf]` that the handler prepends.
- Test: `server/tests/test_history_shelves.py`

**Interfaces:**
- Consumes: Task 6 logic (reuse one function for "suggestions items" between API and shelf — put it in `history/shelves.py` and have `api/history.py` call it, or vice versa; one implementation only).
- Produces: `/music/home` → `{"shelves": [Usually played now?, Recently played?, ...provider shelves]}` with `Shelf(title, "roomencore", items[:12])`.

- [ ] **Step 1: Write failing tests** — `test_home_local_shelves_first` (seed history so both lists are non-empty → first two shelf titles are exactly `"Usually played now"`, `"Recently played"`, provider `"roomencore"`), `test_home_omits_empty_local_shelves`, `test_home_caps_12`, `test_home_survives_history_error` (monkeypatch `app.state.history.recent` to raise `sqlite3.OperationalError` → 200 and provider shelves present) — Review Focus 1.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement; catch `Exception`, log with `logger.exception`, skip local shelves.
- [ ] **Step 4:** PASS; full suite + ruff PASS.
- [ ] **Step 5:** Commit `feat(server): local history shelves on Home`.

### Task 8: Client and web Settings

**Files:**
- Modify: `packages/client/src/api.ts`, `packages/client/src/automations.ts` (`AppSettings.history_enabled: boolean`), `packages/client/src/music.ts` (types), `packages/client/src/index.ts` (exports)
- Modify: `web/src/settings.ts`
- Test: the existing client test dir and `web/test/` (follow the files already there for settings)

**Interfaces:**
- Produces (client): `recent(opts?: { limit?: number; roomId?: string }): Promise<{ items: HistoryItem[] }>`, `suggestions(opts?: { limit?: number; roomId?: string }): Promise<{ items: SuggestedItem[] }>`, `clearHistory(): Promise<void>`, `setHistoryEnabled(enabled: boolean): Promise<AppSettings>`. `HistoryItem = Item & { played_at: string; rooms: string[] }`, `SuggestedItem = Item & { score: number }` (use the client's existing music `Item` type name). Query string built with `URLSearchParams`, `room_id` key.
- Web Settings: a switch labelled "Remember what's played" bound to `history_enabled`, and a "Clear play history" button that asks `confirm("Clear all play history? This can't be undone.")` before calling `clearHistory()`. Both disabled when the user cannot edit settings (follow how the country control handles that).

- [ ] **Step 1: Write failing tests** — client: each method hits the right method/path/body (mock fetch like existing client tests). Web: toggling calls `setHistoryEnabled(false)`; clear with confirm=false does not call `clearHistory`, with confirm=true does.
- [ ] **Step 2:** Run `npm test` in `packages/client` and `web` (use the scripts in their `package.json`) — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Tests PASS; `npm run build` (or the typecheck script) in both PASS.
- [ ] **Step 5:** Commit `feat(web): history settings and client methods`.

### Task 9: Home Assistant actions and policy

**Files:**
- Modify: `custom_components/roomencore/services.py`, `services.yaml`, `strings.json`, `translations/en.json`
- Modify: `custom_components/roomencore/policy.py` (rows after the settings rows)
- Test: `integration-tests/tests/test_services.py`, `integration-tests/tests/test_policy.py`, and `integration-tests/tests/fake_server.py` (add the two GET routes)

**Interfaces:**
- Produces: `roomencore.get_recent` and `roomencore.get_suggestions`, `SupportsResponse.ONLY`, schema `{**BASE, vol.Optional("entity_id"): ONE_ENTITY, vol.Optional("limit"): vol.All(vol.Coerce(int), vol.Range(1, 50))}`. With `entity_id`: `entry, room_id = _entity(hass, entity_id, "media_player")` and send `room_id`; else `_entry(hass, data)`. `limit` default 10. Calls `GET /history/recent?…` / `GET /suggestions?…` and returns `_response(reply)`.
- Policy rows: `("GET", "/history/recent", False, frozenset({"limit", "room_id"}))`, `("GET", "/suggestions", False, frozenset({"limit", "room_id"}))`, `("DELETE", "/history", True, frozenset())`, `("PUT", "/settings/history", True, frozenset())`.

- [ ] **Step 1: Write failing tests** — services: `get_suggestions` without entity returns the fake server's `{"items": [...]}` and the request had `limit=10`; with a room entity the request carries that room's `room_id`; `limit=0` is rejected. Policy: non-admin may GET both lists with `limit`/`room_id`, an unknown query key is refused, non-admin `DELETE /history` and `PUT /settings/history` refused, admin allowed.
- [ ] **Step 2:** Run the integration tests the way the repo's CI does (see `.github/workflows` or `integration-tests/README`) — FAIL.
- [ ] **Step 3:** Implement; add service descriptions/fields to `services.yaml`, `strings.json`, `translations/en.json` matching existing actions.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ha): get_recent and get_suggestions actions`.
