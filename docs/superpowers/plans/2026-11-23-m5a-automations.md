# M5a Automations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Declarative server-side automations (triggers → conditions → actions), a settings store with automatic location, an API for Shortcuts/HA, an HA bridge (switch/button/services/events) and a web settings panel + automation editor.

**Architecture:** New package `roomencore/automations/` with a module registry per kind (triggers, conditions, actions). An `Engine` subscribes to the `StateStore`, diffs consecutive snapshots for state triggers, and runs a minute scheduler for time/sun triggers. Storage in SQLite (same pattern as `scenes/store.py`). New package `roomencore/settings/` for key-value settings and the location chain. REST routers `api/automations.py`, `api/settings.py`.

**Tech Stack:** Python 3.12, FastAPI, SQLite, `astral`, `tzdata`; Lit + TypeScript web; HA custom integration.

**Spec:** `docs/superpowers/specs/2026-11-23-m5a-automations-design.md`

## Global Constraints

- API under `/api/v1`, bearer token on everything except `/health`. Volumes 0–100.
- Tests use `FakeBackend`, never real speakers. TDD: failing test first. Ruff line length 100.
- Names: RoomEncore / `roomencore`. Never print token values.
- Manual/API run ignores `enabled`, cooldown and conditions; triggers respect all three.
- Weekdays Mon=0. `wait` ≤ 3600 s, `fade_s` ≤ 600, `run_automation` depth ≤ 3, run log 50 per automation, default cooldown 60 s.
- No external location services.

## Review Focus

1. A room id referenced by an automation is gone/unavailable → the action skips that room (logged in the run), does not crash the engine.
2. A trigger whose own action causes the same trigger (volume_above → set_volume) → loop guard + cooldown stop repeated runs (test in Task 5).
3. Server restart inside the trigger minute → `time` fires at most once per minute key; no backlog of missed times on startup.
4. Sun trigger with no location → never fires and the catalog/API marks it `needs_location`.
5. Deleting an automation while it runs → run finishes or is cancelled; no exception escapes the engine task.

---

### Task 1: Settings store + location chain + API

**Files:**
- Modify: `server/src/roomencore/db.py` (append migrations), `server/pyproject.toml` (deps `astral`, `tzdata`), `addon/roomencore/config.yaml` (`homeassistant_api: true`), `server/src/roomencore/supervisor.py` (`core_location`), `server/src/roomencore/state.py` (`SettingsChanged`), `server/src/roomencore/api/ws.py`, `server/src/roomencore/app.py`
- Create: `server/src/roomencore/settings/__init__.py`, `settings/store.py`, `settings/location.py`, `server/src/roomencore/api/settings.py`
- Test: `server/tests/test_settings_store.py`, `server/tests/test_rest_settings.py`, `server/tests/test_supervisor.py` (extend)

**Interfaces:**
- Produces: `Location(lat: float, lon: float, tz: str, source: Literal["manual","device","ha"])`; `SettingsStore(conn)` with `location() -> Location | None`, `set_location(loc) -> bool` (False when `source=="ha"` and the saved one is manual/device), `country() -> str | None`, `set_country(c)`; `tz(settings_store) -> ZoneInfo` (location tz, else local); `async core_location(token, get=aiohttp_get) -> Location | None`; `StateStore.settings_changed()` emitting `SettingsChanged()` → WS `{"type":"settings_changed"}`; `app.state.settings_store`.
- Migrations appended: `automations`, `automation_runs`, `settings` tables exactly as in the spec.

- [ ] Test `test_ha_does_not_override_manual`: set manual (59.9, 10.7, "Europe/Oslo"), then `set_location(ha …)` returns False and location stays manual; with nothing saved, ha is accepted.
- [ ] Test `test_core_location_reads_core_config`: fake `get` returns `{"latitude":59.9,"longitude":10.7,"time_zone":"Europe/Oslo"}` → Location(source="ha"); exception → None.
- [ ] Test REST: `GET /api/v1/settings` → `{"location": null, "country": null}`; `PUT /settings/location` with invalid tz → 400; valid → 200 and `GET` echoes; `GET /settings/timezones` contains "Europe/Oslo"; lat outside ±90 → 400 (Pydantic 422 mapped as the app does).
- [ ] Run, see fail; implement; lifespan: if no location saved and `settings.supervisor_token`, call `core_location` and save. Run `uv run pytest -q`, ruff. Commit `feat(server): settings store and location chain`.

### Task 2: Source kind + SourceStarted event

**Files:**
- Create: `server/src/roomencore/automations/__init__.py`, `automations/sources.py`
- Modify: `state.py` (`SourceStarted(group_id: str, item_id: str | None, uri: str)` + `source_started()`), `music/play.py` (emit after enqueue when mode in play_now/replace; item id = context or ref), `scenes/player.py` (emit with scene.source.id/uri)
- Test: `server/tests/test_automation_sources.py`, extend `test_scene_player.py`

**Interfaces:**
- Produces: `kind_of(uri: str | None) -> Literal["tv","line_in","radio","service"] | None` using the spec prefixes.

- [ ] Tests: each prefix in the spec maps to its kind; `None`/"" → None; `x-sonos-spotify:...` → service. Scene play emits `SourceStarted("RINCON_A", "p1", "uri:mix")` (subscribe and read events).
- [ ] Implement; run; commit `feat(server): source kind and SourceStarted event`.

### Task 3: Automation model, validation, store

**Files:**
- Create: `automations/model.py`, `automations/store.py`, `automations/registry.py`
- Test: `server/tests/test_automation_store.py`

**Interfaces:**
- Produces: `Automation(id, name, enabled: bool, cooldown_s: int, triggers: list[dict], conditions: list[dict], actions: list[dict])` frozen dataclass with `to_dict()` / `from_dict()`. `Registry` with `triggers: dict[str, TriggerType]`, `conditions`, `actions`; each type has `fields: list[Field]` (`Field(name, kind, required, options|min|max)`, kinds: room, rooms, scene, playlist, time, weekdays, number, enum, text, automation, source) and `validate(cfg) -> None` raising `InvalidRequest`. `AutomationStore(conn, registry)`: `list()`, `get(id)`, `create(draft)`, `update(id, draft)`, `delete(id)`, `set_enabled(id, bool)`, `add_run(id, trigger, ok, error, at)`, `runs(id, limit=50)`; slug ids with `-2` suffix like scenes.
- [ ] Tests: CRUD round trip; unknown trigger type → InvalidRequest; empty actions → InvalidRequest; `wait` 4000 → InvalidRequest; runs trimmed to 50 newest.
- [ ] Implement (registry filled in Tasks 4/6; here validate shape + delegate per-type validate). Commit.

### Task 4: Trigger modules

**Files:**
- Create: `automations/triggers/__init__.py` (registers all), `triggers/time.py`, `sun.py`, `playback.py`, `volume.py`, `source.py`, `track.py`, `playlist.py`, `manual.py`; `automations/diff.py`
- Test: `server/tests/test_automation_triggers.py`

**Interfaces:**
- Consumes: `kind_of`, `HouseholdState`, `SourceStarted`.
- Produces: state triggers implement `on_state(cfg, prev: HouseholdState, cur: HouseholdState) -> bool`; event triggers `on_event(cfg, event, cur) -> bool`; clock triggers `on_minute(cfg, now: datetime, loc: Location | None) -> bool`. `diff.group_of(state, room_id) -> Group | None`, `diff.is_playing(group)`. `playback` with `for_min` exposes `pending_since` handled by the engine (Task 5): `on_state` returns "arm"/"disarm" via `playback.edge(cfg, prev, cur) -> Literal["start","stop"] | None`. `sun.sun_time(loc, date, event) -> datetime` (astral, in loc tz). `playlist.matches_track(cfg, uri, items: set[str]) -> bool`.
- [ ] Tests: time 07:00 weekdays [0] fires Monday 07:00, not Tuesday; sunset+(-30) fires at astral sunset-30 for Oslo on a fixed date, never with loc None; playback started/stopped edges; volume_above 40 fires 40→41, not 41→45; source fires on service→tv only when kind tv; track artist "abba" matches "ABBA" once per change (same track twice → no); playlist fires on SourceStarted with matching id and via `matches_track`.
- [ ] Implement; commit.

### Task 5: Conditions, actions, engine

**Files:**
- Create: `automations/conditions.py`, `automations/actions/__init__.py`, `actions/playback.py` (play_scene, play_source, pause), `actions/volume.py` (set_volume with fade, mute), `actions/grouping.py`, `actions/flow.py` (wait, run_automation), `automations/engine.py`
- Modify: `state.py` (`AutomationRan(id, name, ok, error, trigger)`, `AutomationsChanged()`), `api/ws.py`, `app.py` (start/stop engine in lifespan; `app.state.automations`, `app.state.engine`)
- Test: `server/tests/test_automation_actions.py`, `server/tests/test_automation_engine.py`

**Interfaces:**
- Produces: `ActionContext(backend, store, scenes, automations, engine, depth)`; each action `async run(cfg, ctx)`. `Engine(store, backend, scenes, automations, settings_store, now=datetime.now)` with `start()`, `stop()`, `handle(event)` (for tests), `tick()` (minute evaluation), `async run(id, trigger="manual") -> RunResult`, `trigger(id, reason)` (fires with checks, schedules task). Fade: steps every 1 s from current room volume to target, ≤ 600 s.
- [ ] Action tests on FakeBackend: set_volume absolute/delta clamps 0–100; fade 3 s with patched sleep ends at target; pause [] pauses every group; group/ungroup; play_source calls enqueue play_now and emits SourceStarted; unknown room skipped and recorded.
- [ ] Engine tests: time trigger fires once per minute key even if `tick()` twice; disabled automation doesn't fire on trigger but `run()` works; cooldown blocks second trigger within 60 s; condition room_playing false blocks; loop guard (volume_above → set_volume 50) runs once; run_automation depth 4 fails; AutomationRan emitted with ok/error; playback `for_min` 2 fires only after state held 2 minutes; deleting automation mid-run doesn't raise.
- [ ] Implement; commit.

### Task 6: Automations API + catalog

**Files:**
- Create: `server/src/roomencore/api/automations.py`, `automations/catalog.py`
- Test: `server/tests/test_rest_automations.py`

**Interfaces:**
- Produces endpoints in the spec; `GET /automations` items include `last_run` {at, ok, error, trigger} | null; `GET /automations/catalog` → `{"triggers":[{"type","label","fields":[...],"needs_location":bool}], "conditions":[...], "actions":[...]}`. CRUD calls `store.automations_changed()`.
- [ ] Tests: CRUD round trip; `POST /{id}/run` 202 and later run log has entry ok; unknown id 404; `PUT /{id}/enabled`; catalog has all spec types and sun has `needs_location: true` when no location.
- [ ] Implement; bump version in nothing yet; commit.

### Task 7: HA integration

**Files:**
- Create: `custom_components/roomencore/switch.py`, `button.py`, `automations.py` (shared fetch/refresh helper)
- Modify: `__init__.py` (PLATFORMS, bus events in `on_message`, location push on connect), `services.yaml`, services registration file, `strings.json`/translations if services need them
- Test: existing integration tests directory if present; else a pure-function test for event mapping

**Interfaces:**
- WS → bus: `automation_ran` → `roomencore_automation_ran`, `source_changed` → `roomencore_source_changed`, `track_changed` → `roomencore_track_changed` (server side: engine emits `MusicEvent`-style payloads for source/track changes, added in Task 5's engine diff — use `store.music_event({"type":"source_changed",...})`).
- Services `run_automation {automation_id}`, `set_automation_enabled {automation_id, enabled}`.
- [ ] Implement; test what is testable; commit.

### Task 8: Web client + settings panel + automation editor

**Files:**
- Modify: `packages/client/src/api.ts`, `types.ts`, `store.ts` (new message types), `web/src/app-root.ts` (open settings, automations)
- Create: `web/src/views/settings-panel.ts`, `web/src/views/automations-view.ts`, `web/src/views/automation-editor.ts`, `web/src/automation-form.ts` (pure helpers: default cfg from catalog fields, summary text)
- Test: `web/test/automation-form.test.ts`, `web/test/settings-panel.test.ts`

- [ ] Tests: `defaultConfig(type, catalog)` fills required fields; `summary(automation, rooms, scenes)` → "07:00 Mon–Fri → play Morning"; settings panel renders tz `<select>` with current tz selected and "Use this device's location" calls `api.setLocation` with source device.
- [ ] Implement; `npm test`, `npm run typecheck`, `npm run build`; commit.

### Task 9: Verify + docs

- [ ] `uv run pytest -q`, `uv run ruff check`, web test/typecheck/build all pass.
- [ ] Update `docs/handoff.md` state and API notes (Shortcuts example). Commit.
