# M5a — Automations, Settings panel, HA automation bridge

Date: 2026-11-23 · Branch: `m5a-automations` · Target release: 0.6.0

## Intent

RoomEncore should react to things on its own: an alarm-style "play Morning scene at 07:00 on weekdays", a "lower the TV volume after 23:00", a "when the radio starts in the Kitchen, also group the Bathroom". It must work **standalone** (no HA) and be **API-first** so other apps (iPhone Shortcuts, HA, scripts) can list, run and toggle automations and scenes over the local API. HA should be able to both *consume* RoomEncore automations (switches, buttons, events) and *be* the automation creator (services + events it can build its own automations on).

All user-editable settings come together in one **Settings panel** in the web app, with proper dropdowns rather than free text.

## Goals

- Declarative automations: **trigger(s) → optional conditions → ordered actions**.
- Every trigger/condition/action type is a small module registered in a registry; adding one never touches the engine.
- Everything is reachable over `/api/v1` (CRUD, run, enable/disable, run log, catalog for dropdowns).
- Safety: enable/disable, cooldown, last-run log, "Test now".
- Location (lat/lon/time zone) resolved automatically when possible, editable in Settings.
- HA: switch (enabled) + button (run) per automation, services, bus events for automation runs, source changes and track changes; HA pushes its location.

## Non-goals (this milestone)

Media-list API with covers for dashboards, crossfade/sleep timer, regroup-on-TV, Sonos alarm import, presence triggers, templates gallery, play-history suggestions (M5b), small HA cards, party queue (M6). See `docs/roadmap.md` roadmap.

## Anti-goals

- An automation that fires repeatedly in a loop (e.g. "volume above 40 → set volume 50"). Cooldown + loop guard prevent it.
- Blasting a room unexpectedly: volume actions are clamped 0–100 and fades are bounded; "Test now" runs the real actions, so the UI says so.
- Calling external services for location (no IP geolocation).
- Streaming audio. Speakers still play from the service.

## Approaches

1. **In-server engine, declarative JSON automations in SQLite, pluggable modules** — *chosen*. Works without HA, one source of truth, API-first, HA consumes it.
2. HA-only (generate HA automations) — rejected: standalone users get nothing, and HA YAML can't see RoomEncore's richer state (playlist started, source kind).
3. Rules DSL / scripting — rejected: too complex for the web editor and unsafe to expose over the API.

The user picked 1 and asked for both playlist-trigger modes.

## Data model

```jsonc
{
  "id": "morning-kitchen",            // slug, server-assigned like scenes
  "name": "Morning kitchen",
  "enabled": true,
  "cooldown_s": 60,                   // default 60; 0 allowed only for manual trigger
  "triggers":   [ { "type": "time", "at": "07:00", "weekdays": [0,1,2,3,4] } ],
  "conditions": [ { "type": "room_playing", "room": "RINCON_x", "playing": false } ],
  "actions":    [ { "type": "play_scene", "scene_id": "morning" },
                  { "type": "set_volume", "rooms": ["RINCON_x"], "volume": 20, "fade_s": 30 } ]
}
```

Any trigger fires the automation (OR). All conditions must hold (AND). Actions run in order.

Tables (append to `db.py` MIGRATIONS):
- `automations (id TEXT PK, name TEXT, body TEXT)` — mirrors `scenes`.
- `automation_runs (id INTEGER PK, automation_id TEXT, at REAL, trigger TEXT, ok INTEGER, error TEXT)` — keep last 50 per automation.
- `settings (key TEXT PK, value TEXT)` — JSON values.

### Triggers

| type | fields | fires when |
|---|---|---|
| `time` | `at` "HH:MM", `weekdays` [0–6] (Mon=0, empty = every day) | local wall-clock minute matches |
| `sun` | `event` sunrise\|sunset, `offset_min` (±) | sun time ± offset (needs location) |
| `playback` | `room`, `state` started\|stopped, `for_min` (optional) | group containing room changes PLAYING↔not; with `for_min`, only after the state has held that long |
| `volume_above` | `room`, `level` | room volume crosses from ≤level to >level |
| `source` | `room`, `kind` tv\|line_in\|radio\|service | source kind of the room's group changes to `kind` |
| `track` | `room` (optional = any), `field` title\|artist\|album, `match` (case-insensitive substring) | current track changes and the field matches |
| `playlist` | `room` (optional), `playlist_id`, `playlist_title` | RoomEncore started that playlist (SourceStarted), or fallback: the new track's URI is in the cached playlist items |
| `manual` | — | only via API/UI/HA (always implicitly available; this type just makes it explicit) |

Every automation can be run via the API regardless of its triggers.

### Conditions

`time_window` {from, to} (wraps midnight), `weekdays` {days}, `room_playing` {room, playing: bool}.

### Actions

| type | fields |
|---|---|
| `play_scene` | `scene_id` |
| `play_source` | `rooms`, `source` (SourceIn shape, as scenes use) |
| `set_volume` | `rooms`, `volume` (absolute) or `delta` (relative), `fade_s` (0–600) |
| `mute` | `rooms`, `muted` |
| `pause` | `rooms` (empty = all) |
| `group` | `coordinator`, `members` |
| `ungroup` | `rooms` |
| `wait` | `seconds` (≤ 3600) |
| `run_automation` | `automation_id` (depth limit 3, no self-recursion) |

Rooms are referenced by stable room id (UUID/RINCON), shown by name in the UI.

## Source kind detection

`sources.py: kind_of(uri) -> "tv"|"line_in"|"radio"|"service"|None` by prefix: `x-sonos-htastream` → tv; `x-rincon-stream` → line_in; `x-sonosapi-stream`, `x-rincon-mp3radio`, `aac:`, `hls-radio`, `x-sonosapi-radio` → radio; any other non-empty → service. The engine derives it from `group.track.uri`.

## Playlist detection

Speakers don't report the playlist when polled. Two complementary paths (user asked for both):

1. **SourceStarted event**: `StateStore.source_started(group_id, item)` is emitted when RoomEncore itself starts something (queue `play_now`/`replace` APIs, `play_scene`, `play_source` action). The `playlist` trigger matches `item.id == playlist_id` (or the URI).
2. **Fallback**: when a track changes in a watched room, look up the cached item list of each watched playlist (`get_playlist_items`, cached 10 min) and match the track URI. Fires once per playlist session (re-arms after playback stops or another playlist starts).

## Engine

`automations/engine.py`:
- Subscribes to the StateStore. Keeps the previous snapshot and passes `(prev, cur)` to each *state trigger* module's `matches(cfg, prev, cur, ctx)`. Diff helpers live in `automations/diff.py` (room → group, playing, volume, source kind, track).
- A **scheduler task** ticks every 15 s and evaluates *time triggers* (`time`, `sun`, and `playback.for_min` timers) per minute (once per minute key, so ticks never double-fire).
- `run(automation, reason)`: checks enabled (manual run ignores enabled? **no** — "Test now" and API run work even when disabled; triggers don't), cooldown (triggers only), conditions (triggers only; API run skips them), then executes actions sequentially. Errors stop the run and are logged. Emits `AutomationRan(id, ok, error, trigger)` on the StateStore.
- **Loop guard**: one active run per automation; triggers that fire during a run are dropped.
- Runs are asyncio tasks; engine `stop()` cancels them.

## Settings

`settings/store.py`: typed get/put over the `settings` table. Keys:
- `location`: `{lat, lon, tz, source: "manual"|"ha"|"device"}`
- `country` (overrides option/env/HA; else existing chain)

**Location resolution** (`settings/location.py`), first wins:
1. Saved with `source: manual` or `device` (user's explicit choice, changeable).
2. HA add-on: `GET http://supervisor/core/api/config` (needs `homeassistant_api: true` in add-on config) at startup → saved with `source: ha` when nothing is saved yet.
3. HA integration pushes `hass.config.latitude/longitude/time_zone` via `PUT /api/v1/settings/location` with `source: ha` on connect. The server accepts `ha` only if the current source isn't manual/device.
4. Web app: first-run banner and Settings button "Use this device's location" (browser geolocation + `Intl` time zone) → `source: device`.
Otherwise the engine uses the server's local time zone and sun triggers report "needs location" (shown in the editor; they don't fire).

## API (all under `/api/v1`, bearer token)

- `GET /automations` · `POST /automations` · `GET/PUT/DELETE /automations/{id}`
- `POST /automations/{id}/run` → 202 (background) — for Shortcuts/HA/Test now
- `PUT /automations/{id}/enabled` `{enabled: bool}`
- `GET /automations/{id}/runs` → last runs
- `GET /automations/catalog` → trigger/condition/action types with field schemas (kind: room, rooms, scene, playlist, time, weekdays, number with min/max, enum with options) so the web editor and HA can render dropdowns without hardcoding
- `GET /settings` · `PUT /settings/location` · `PUT /settings/country`
- `GET /settings/timezones` → IANA list for the dropdown
- Scenes already have `POST /scenes/{id}/play`.

WS messages: `automations_changed`, `automation_ran` {id, name, ok, error, trigger}, `settings_changed`, `source_changed` {group_id, room_ids, kind, prev}, `track_changed` {group_id, room_ids, title, artist, album}.

Shortcuts: a "Get Contents of URL" POST with header `Authorization: Bearer <token>` to `/api/v1/automations/{id}/run` or `/scenes/{id}/play`. The Settings panel shows these URLs with copy buttons (never the token value itself; the user copies the token from where they set it).

## HA integration

- `PLATFORMS += [SWITCH, BUTTON]`.
- `switch.roomencore_<slug>` — enabled toggle; `button.roomencore_<slug>_run` — run. Both refresh on `automations_changed` (same pattern as `scene.py`).
- Bus events: `roomencore_automation_ran`, `roomencore_source_changed`, `roomencore_track_changed` (fired from `on_message`).
- Services: `roomencore.run_automation {automation_id}`, `roomencore.set_automation_enabled {automation_id, enabled}`.
- On connect: push location if HA has one (`PUT /settings/location` source `ha`; the server decides whether to accept).
- HA as creator: existing `play`, `play_scene`, `enqueue` services + new events are enough for HA automations; scenes are already entities.

## Web

- **Settings panel** (new view, opened from the header): sections Location (lat/lon readout, source badge, "Use this device's location", time zone `<select>` from `/settings/timezones`), Country (`<select>` of common Sonos service countries), Gestures (existing swipe settings), Music services (link to existing services sheet), API access (base URL, example Shortcut URLs for each scene/automation, copy buttons).
- **Automations list** + **editor** sheet modeled on `scene-editor.ts`: name, enabled toggle, cooldown, triggers/conditions/actions as rows with a type `<select>` and per-field controls rendered from the catalog (room dropdown, scene dropdown, playlist dropdown, time input, weekday chips, number sliders). Buttons: Save, Test now, Delete. Last-run line under each automation.
- First-run banner when location is unset: "Set location for sunrise/sunset automations" → device button.

## Dependencies

`astral` (sun times), `tzdata` (zoneinfo inside Docker/Alpine). Add-on: `homeassistant_api: true`.

## Testing

TDD with FakeBackend. Unit tests per trigger/condition/action module, engine tests with an injectable clock (`now()` function) and manual `tick()`, API tests with httpx, settings/location tests with fake `get`. Web: vitest for catalog-driven form helpers. HA integration: existing test approach (if any) or a manual check.

## Builder's calls (made by me, flag if wrong)

- Manual/API run ignores `enabled`, cooldown and conditions (so "Test now" and Shortcuts always work). Triggers respect all three.
- Weekday numbering Mon=0 (Python), UI shows names.
- Scheduler resolution is one minute; `time` triggers fire in the minute they match even after a server restart mid-minute (dedupe by minute key in memory only).
- Run log keeps 50 entries per automation.
- `volume_above` fires on crossing only, not while above.
- Country select uses a short list plus "Other (type code)".
