# Scene extras (crossfade, sleep timer, EQ) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scenes can set crossfade, a sleep timer and per-room EQ, and the same three controls work on their own from the web app, the API, Home Assistant and automations.

**Architecture:** New fields on `Room`/`Group` with defaults. The SoCo backend reads them on a slow path (a cache filled at start, on full refreshes, every 60 s and after our own `set_*`), and `_read_household` merges the cache without making calls. REST, scenes, an automation action, the web app and the HA integration sit on three new backend methods.

**Tech Stack:** Python 3 / FastAPI / SoCo / pytest (server), TypeScript + Lit + vitest (web, client), Home Assistant custom integration + pytest-homeassistant (integration-tests).

**Spec:** `docs/superpowers/specs/2026-11-24-scene-extras-design.md` (read its "Settled after a builder read the spec" list; it overrides the body where they differ).

## Global Constraints

- Ranges: bass and treble −10..10 (int); API/HA/automation sleep minutes 0–1439 with 0 (and API `null`) = off; scene `sleep_timer_min` 1–1439; scene "leave as is" = `None`.
- Defaults: `Room.bass=0, treble=0, loudness=True, eq_supported=True`; `Group.crossfade=False, sleep_timer_s=None, sleep_timer_at=None`.
- API under `/api/v1`, bearer token; command routes are POST and return 204. Unknown id → 404 (`NotFound`), bad value → 400 (`InvalidRequest`) or 422 (pydantic).
- Tests use `FakeBackend` / existing SoCo doubles, never real speakers. TDD: failing test first.
- Copy: sentence case, short labels ("Sleep timer", "Crossfade", "Bass", "Treble", "Loudness", "Reset", "EQ", "Leave as is").
- HA: `MIN_SERVER = "0.8.0"`; new routes are not admin-only.
- Name is RoomEncore; "Sonos" only descriptively.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A scene saved before 0.8.0 (no new keys in its JSON) plays exactly as before and calls none of `set_crossfade` / `set_sleep_timer` / `set_room_eq` — Task 4 test `test_old_scene_calls_no_new_methods`.
2. One room's EQ raising (SoCoException, `InvalidRequest` for unsupported, or unavailable) doesn't stop the scene; crossfade/sleep failures likewise — Task 4 test `test_eq_failure_does_not_stop_scene`.
3. The sleep timer survives `play_now`: it is set after the source starts, also for radio sources and scenes with no source — Task 4 test `test_order_*`.
4. A speaker event refresh makes no extra SoCo EQ/timer calls — Task 2 test `test_event_refresh_reads_no_sound_settings`.
5. The countdown in Now playing and HA `sleep_timer_end` compute from `sleep_timer_s` + `sleep_timer_at`, not a stale "remaining" — Task 6 test and Task 8 test.

---

### Task 1: Model, backend protocol, FakeBackend

**Files:**
- Modify: `server/src/roomencore/model.py` (`Room`, `Group`)
- Modify: `server/src/roomencore/sonos/backend.py` (Protocol, after `set_play_mode`)
- Modify: `server/src/roomencore/sonos/fake.py` (next to `set_room_mute` / `set_play_mode`)
- Test: `server/tests/test_fake_backend.py`

**Interfaces:**
- Produces:
  - `Room.bass: int = 0`, `Room.treble: int = 0`, `Room.loudness: bool = True`, `Room.eq_supported: bool = True`
  - `Group.crossfade: bool = False`, `Group.sleep_timer_s: int | None = None`, `Group.sleep_timer_at: float | None = None` (epoch seconds, like `position_at`)
  - `async set_crossfade(group_id: str, on: bool) -> None`
  - `async set_sleep_timer(group_id: str, seconds: int | None) -> None` (`None` or 0 clears; valid 0..86340)
  - `async set_room_eq(room_id: str, bass: int | None = None, treble: int | None = None, loudness: bool | None = None) -> None`
  - Errors: unknown id → `NotFound`; bass/treble outside −10..10, negative/too-large seconds, or a room with `eq_supported=False` → `InvalidRequest`.
  - `FakeBackend` gets a way for tests to mark a room EQ-unsupported (e.g. `fake.set_eq_supported(room_id, False)`), and records sleep timer with `sleep_timer_at = time.time()`.

- [ ] **Step 1: Failing tests** in `test_fake_backend.py`: `test_set_crossfade_reflects_in_state`, `test_set_sleep_timer_sets_and_clears` (seconds 1800 → `sleep_timer_s == 1800` and `sleep_timer_at` not None; `None` → both None; `0` → both None), `test_set_room_eq_partial` (set bass=3 only → treble stays 0, loudness stays True), `test_eq_range_errors` (bass=11, treble=-11 → `InvalidRequest`), `test_unknown_ids_raise_not_found` (all three methods), `test_eq_unsupported_room_rejects`. Each set must emit a state change the same way `set_room_mute` does.
- [ ] **Step 2:** `cd server && uv run pytest tests/test_fake_backend.py -q` → new tests FAIL.
- [ ] **Step 3:** Add fields with defaults (keep existing field order; new fields go at the end of each dataclass). Add Protocol methods. Implement in `FakeBackend`, validating in a shared helper (e.g. `sonos/sound.py` with `check_eq(bass, treble)` and `check_sleep(seconds)`) so Task 2 reuses it.
- [ ] **Step 4:** `uv run pytest -q && uv run ruff check` → all PASS.
- [ ] **Step 5:** Commit `feat(server): crossfade, sleep timer and EQ in model and fake backend`.

### Task 2: SoCo backend — set methods and the sound-settings cache

**Files:**
- Modify: `server/src/roomencore/sonos/soco_backend.py`
- Test: `server/tests/test_soco_backend.py`

**Interfaces:**
- Consumes: Task 1 fields, Protocol and validation helpers.
- Produces: SoCo implementations of the three methods; state carries real values.

Cache: `self._room_eq: dict[room_uid, tuple[int, int, bool, bool]]` (bass, treble, loudness, supported) and `self._group_sound: dict[coordinator_uid, tuple[bool, int | None, float]]` (crossfade, sleep seconds, read_at). `_read_household` merges them into `Room`/`Group` with `dataclasses.replace` and makes no SoCo calls for them. A `_read_sound()` pass (in `_run`, off the event loop) reads `bass`, `treble`, `loudness` per available room and `cross_fade`, `get_sleep_timer()` per coordinator. A read that fails with an unsupported/UPnP error marks the room `supported=False`; other errors keep the previous cache value. Call `_read_sound()` on full refreshes (start, rediscovery, poll passes) and from a new `_sound_loop()` task every 60 s added next to `_poll_loop()` in `start()` (line ~102), then push a refresh. `set_*` writes through SoCo (`coord.cross_fade = on`, `coord.set_sleep_timer(seconds or None)`, `speaker.bass/treble/loudness = …` only for values given), updates the cache, then goes through the normal refresh path so `state_changed` is pushed.

- [ ] **Step 1: Failing tests:** `test_set_crossfade_calls_soco`, `test_set_sleep_timer_calls_soco` (0 → `set_sleep_timer(None)`), `test_set_room_eq_sets_only_given_values`, `test_sound_cache_merges_into_state` (after `_read_sound`, state shows bass/treble/loudness/crossfade/sleep values from the doubles), `test_event_refresh_reads_no_sound_settings` (an event-driven `_read_household` doesn't touch `bass`/`treble`/`loudness`/`cross_fade`/`get_sleep_timer` on the doubles), `test_eq_unsupported_marks_room` (bass read raises → `eq_supported False`, `set_room_eq` → `InvalidRequest`).
- [ ] **Step 2:** `uv run pytest tests/test_soco_backend.py -q` → FAIL.
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** `uv run pytest -q && uv run ruff check` → PASS.
- [ ] **Step 5:** Commit `feat(server): read and set sound settings on SoCo speakers`.

### Task 3: REST routes

**Files:**
- Modify: `server/src/roomencore/api/rest.py`
- Test: `server/tests/test_rest_control.py`

**Interfaces:**
- Produces:
  - `POST /api/v1/groups/{group_id}/crossfade` body `{"on": bool}` → 204
  - `POST /api/v1/groups/{group_id}/sleep-timer` body `{"minutes": int | null}` (0–1439; 0/null clear; else `seconds = minutes*60`) → 204
  - `POST /api/v1/rooms/{room_id}/eq` body `{"bass"?: int, "treble"?: int, "loudness"?: bool}` → 204; empty body → 400.

- [ ] **Step 1: Failing tests:** each route 204 and the fake's state changes; `minutes: 1440` → 422; `minutes: -1` → 422; `bass: 11` → 422; `{}` to `/eq` → 400; unknown group/room → 404; no token → 401.
- [ ] **Step 2:** `uv run pytest tests/test_rest_control.py -q` → FAIL.
- [ ] **Step 3:** Pydantic models with `Field(ge=, le=)`, routes following the `play-mode` pattern.
- [ ] **Step 4:** full suite + ruff PASS.
- [ ] **Step 5:** Commit `feat(api): crossfade, sleep timer and EQ routes`.

### Task 4: Scenes

**Files:**
- Modify: `server/src/roomencore/scenes/model.py`, `scenes/store.py` (`validate`, `_encode`, `_decode`), `api/scenes.py` (`SceneRoomIn`, `SceneIn.to_draft`), `scenes/player.py`
- Test: `server/tests/test_scene_store.py`, `test_rest_scenes.py`, `test_scene_player.py`

**Interfaces:**
- Consumes: Task 1 methods.
- Produces: `SceneRoom.bass: int | None = None`, `treble: int | None = None`, `loudness: bool | None = None`; `Scene`/`SceneDraft` `crossfade: bool | None = None`, `sleep_timer_min: int | None = None`. JSON keys use the same names. Web (Task 7) sends/receives these.

`play_scene` order (spec): regroup → per present room: volume, then `set_room_eq` if any EQ field is not None → source (existing radio / queue branches, no early `return`s) → play mode (existing rule: none-source and queueable sources only) → crossfade if not None → sleep timer if not None (`minutes*60`) last. EQ, crossfade and sleep failures (`Exception` from the backend call, except `asyncio.CancelledError`) are logged with `log.warning` and skipped.

- [ ] **Step 1: Failing tests:** store: `test_old_scene_json_loads_with_none_extras`, validation rejects `sleep_timer_min` 0 and 1440 and bass 11 (400 via API); API round trip of all new fields; player: `test_old_scene_calls_no_new_methods`, `test_order_queue_source` (call order list ends `…enqueue, set_play_mode, set_crossfade, set_sleep_timer`), `test_order_radio_source` and `test_order_no_source` (crossfade + sleep still applied, sleep last), `test_eq_failure_does_not_stop_scene` (one room's `set_room_eq` raises → other room's EQ, source and sleep timer still happen).
- [ ] **Step 2:** run the three test files → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** full suite + ruff PASS.
- [ ] **Step 5:** Commit `feat(scenes): crossfade, sleep timer and per-room EQ in scenes`.

### Task 5: Automation action "Sleep timer"

**Files:**
- Create: `server/src/roomencore/automations/actions/sound.py`
- Modify: `server/src/roomencore/automations/actions/__init__.py` (import and loop include `sound`)
- Test: `server/tests/test_automation_actions.py`

**Interfaces:**
- Produces: action type `sleep_timer`, label "Sleep timer", fields `Field("rooms","rooms",label="Rooms")`, `Field("minutes","number",min=0,max=1439,label="Minutes")`. Runs `set_sleep_timer(group_id, minutes*60 or None)` once per distinct group of `ctx.present(cfg["rooms"])` (group via `ctx.store.snapshot().rooms[r].group_id`).

- [ ] **Step 1: Failing tests:** two rooms in one group → one call; minutes 0 → `None`; no rooms present → no calls (same as the other room actions); the type appears in the registry listing.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement copying `volume.py`'s pattern. **Step 4:** full suite + ruff PASS.
- [ ] **Step 5:** Commit `feat(automations): sleep timer action`.

### Task 6: Client + Now playing (sleep timer, crossfade)

**Files:**
- Modify: `packages/client/src/types.ts` (Room/Group fields), `packages/client/src/api.ts` (next to `setPlayMode`)
- Modify: `web/src/views/now-playing.ts`; create `web/src/views/sleep-sheet.ts` if the sheet is more than a few lines
- Modify: `web/test/fixtures.ts`; Test: `web/test/now-playing.test.ts`

**Interfaces:**
- Produces: `setCrossfade(groupId: string, on: boolean): Promise<void>`, `setSleepTimer(groupId: string, minutes: number | null): Promise<void>`, `setRoomEq(roomId: string, eq: { bass?: number; treble?: number; loudness?: boolean }): Promise<void>`; types `Room.bass/treble/loudness/eq_supported`, `Group.crossfade/sleep_timer_s/sleep_timer_at`.
- A pure helper `sleepLeftMin(group, nowS): number | null` (ceil of remaining minutes, null when off or ≤0), computed like `web/src/progress.ts`.

Now playing gets a "Sleep timer" button (shows "23 min" while running) opening a sheet with Off / 15 / 30 / 45 / 60 / 90 min, and a "Crossfade" toggle in the same area as shuffle/repeat. Fit a phone width; follow the existing sheet components (`group-sheet.ts`).

- [ ] **Step 1: Failing tests:** `sleepLeftMin` (sleep_timer_s 1800 read 7 min ago → 23); picking 30 calls `setSleepTimer(g, 30)`, Off calls `setSleepTimer(g, null)`; crossfade toggle calls `setCrossfade(g, true)`; button label shows time left.
- [ ] **Step 2:** `npm test -w web -- now-playing` (or the repo's vitest command) → FAIL.
- [ ] **Step 3:** implement. **Step 4:** `npm test` and `npm run build` (both workspaces) PASS, plus typecheck/lint if the repo has them.
- [ ] **Step 5:** Commit `feat(web): sleep timer and crossfade in now playing`.

### Task 7: Volume panel EQ + scene editor

**Files:**
- Modify: `web/src/views/volume-panel.ts` (create `web/src/views/eq-controls.ts` for the shared controls), `web/src/views/scene-editor.ts`
- Test: `web/test/volume-panel.test.ts`, `web/test/scenes.test.ts`

**Interfaces:**
- Consumes: Task 6 client methods/types; Task 4 scene JSON fields.

Volume panel: each room row with `eq_supported` gets an "EQ" disclosure: Bass and Treble sliders (−10..10, step 1), Loudness switch, "Reset" (0/0/on, one `setRoomEq` call). Slider changes send on `change` (not every `input`). Scene editor: Crossfade select (Leave as is / On / Off), Sleep timer select (Leave as is / 15 / 30 / 45 / 60 / 90 / 120 min, plus "N min" for a stored value outside those), per room a collapsed "EQ" part (Leave as is / Set) showing the same `eq-controls` when set.

- [ ] **Step 1: Failing tests:** EQ disclosure hidden when `eq_supported` false; bass change calls `setRoomEq(room, {bass: 4})`; Reset calls `setRoomEq(room, {bass: 0, treble: 0, loudness: true})`; scene editor round trip keeps `crossfade`, `sleep_timer_min` (including 75) and per-room EQ, and a scene with nothing set saves with the fields null/absent.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** `npm test` + build PASS.
- [ ] **Step 5:** Commit `feat(web): EQ in the volume panel and scene extras in the editor`.

### Task 8: Home Assistant integration

**Files:**
- Modify: `custom_components/roomencore/services.py` (`SCHEMAS`, handlers, registration), `services.yaml`, `strings.json`, `translations/*.json`, `media_player.py` (`extra_state_attributes`), `policy.py` (lines ~26 and ~28), `const.py` (`MIN_SERVER = "0.8.0"`)
- Test: `integration-tests/tests/test_services.py`, `test_media_player.py`, `test_policy.py`, `fake_server.py` if routes must exist there

**Interfaces:**
- Consumes: Task 3 routes.
- Produces: services `roomencore.set_sleep_timer` (`entity_id`, `minutes` 0–1439) → `POST /groups/{g}/sleep-timer {"minutes": m}` via `_group_of`; `roomencore.set_crossfade` (`entity_id`, `enabled`) → `POST /groups/{g}/crossfade {"on": enabled}`; `roomencore.set_eq` (`entity_id`, optional `bass`/`treble` −10..10, `loudness`; `cv.has_at_least_one_key("bass","treble","loudness")`) → `POST /rooms/{room}/eq` with only the given keys. Media player attributes: `sleep_timer_end` (ISO datetime string, UTC, `sleep_timer_at + sleep_timer_s`, None when off), `crossfade`, `bass`, `treble`, `loudness`. Policy: `crossfade|sleep-timer` added to the group command row, `eq` to the room row, not admin-only.

- [ ] **Step 1: Failing tests:** each service hits the right route and body; `set_eq` with no values is rejected; attributes from a fake state (`sleep_timer_s=600, sleep_timer_at=T` → `sleep_timer_end == datetime.fromtimestamp(T+600, UTC).isoformat()`; None when off); policy allows the three routes for a non-admin user.
- [ ] **Step 2:** `cd integration-tests && uv run pytest -q` → FAIL.
- [ ] **Step 3:** implement, including service descriptions and translations in every translations file present.
- [ ] **Step 4:** integration tests + `cd ../server && uv run pytest -q` PASS.
- [ ] **Step 5:** Commit `feat(ha): sleep timer, crossfade and EQ actions and attributes`.
