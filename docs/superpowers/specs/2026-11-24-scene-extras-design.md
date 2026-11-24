# Scene extras — crossfade, sleep timer, EQ (0.8.0)

Status: design, decided by the agent while the owner was away (see
`docs/decisions-2026-11-24.md`, entries 22+). Roadmap item 5 in `docs/handoff.md`
("deferred from M4").

## Intent

A scene should set up the room fully, not only "these rooms, this loud, this music". Evening
scenes want a sleep timer, a dinner scene wants crossfade on, and a bathroom speaker may
want less bass than the living room. The same three controls should also be usable on
their own from the app, Home Assistant and automations, so a scene is not the only way in.

## Goals

- Scenes can optionally set: **crossfade** (group), **sleep timer** (group, minutes) and
  per-room **EQ** (bass, treble, loudness).
- Direct controls:
  - **Now playing**: a sleep timer (off / 15 / 30 / 45 / 60 / 90 min) showing the time
    left, and a crossfade toggle.
  - **Volume panel**: a per-room EQ section (bass, treble, loudness).
- State carries the current values, so every client shows the truth.
- HA actions `roomencore.set_sleep_timer`, `roomencore.set_crossfade`, `roomencore.set_eq`.
- An automation action "Sleep timer" (roadmap item 8 asks for it; it is small).

## Non-goals

- Night mode, speech enhancement, sub/surround levels, balance. These are home-theatre
  settings, and the Sonos app already handles them.
- Alarms (roadmap item 8, "import Sonos alarms").
- Fading the volume down before the sleep timer ends. Sonos does its own fade.

## Anti-goals

- Event refreshes getting slower. Reading 3 EQ values per room on every NOTIFY would
  multiply SOAP calls; these values change rarely.
- Old scenes changing behaviour. Every new field defaults to "leave as is".
- A scene failing because one speaker can't take an EQ value.

## Approaches considered

1. **Read the new values on every refresh.** Always fresh, but it adds about 3 calls per
   room and 2 per group to every event burst. Rejected (anti-goal 1).
2. **Write only, never read.** Cheap, but the UI can't show the real sleep timer or EQ,
   and changes made in the Sonos app are invisible. Rejected.
3. **A separate, slower "sound settings" read (chosen).** The backend keeps a small cache:
   `room_id -> (bass, treble, loudness)` and `group_id -> (crossfade, sleep_timer_s, read_at)`.
   - It is filled on full refreshes (start, rediscovery, poll passes) and by a 60 s timer.
   - After our own `set_*` call it is updated straight away, followed by a re-read of just
     that room or group.
   - `_read_household` merges the cache into `Room` / `Group` without making any calls.

## Design

### Model (`model.py`)

All new fields have defaults, so `FakeBackend` and old snapshots still construct:

- `Room`:
  - `bass: int = 0` (−10..10)
  - `treble: int = 0` (−10..10)
  - `loudness: bool = True`
- `Group`:
  - `crossfade: bool = False`
  - `sleep_timer_s: int | None = None`: seconds left when read.
  - `sleep_timer_at: float | None = None`: the time it was read. Clients count down from
    it, the same way `position_s` / `position_at` work.

### Backend (`sonos/backend.py` Protocol, `soco_backend.py`, `fake.py`)

- `set_crossfade(group_id, on: bool)`: SoCo `coord.cross_fade = on`.
- `set_sleep_timer(group_id, seconds: int | None)`: SoCo `coord.set_sleep_timer(seconds)`.
  `None` clears it.
- `set_room_eq(room_id, bass: int | None = None, treble: int | None = None,
  loudness: bool | None = None)`: sets only the values given.
- Errors: unknown group or room → `NotFound`. A value out of range → `InvalidRequest`
  (validated in the backend too, not only the API, because scenes and automations call it
  directly).
- `FakeBackend` stores the values and reflects them in state.

### API (`api/rest.py`, command routes return 204)

- `POST /api/v1/groups/{id}/crossfade` with body `{"on": bool}`.
- `POST /api/v1/groups/{id}/sleep-timer` with body `{"minutes": int | null}`. Minutes are
  0–1439; `0` and `null` both clear the timer.
- `POST /api/v1/rooms/{id}/eq` with body `{"bass"?: int, "treble"?: int, "loudness"?: bool}`.
  - bass and treble are −10..10.
  - An empty body is a 400.
- `GET /state` carries the new fields automatically through `to_jsonable`.

### Scenes (`scenes/model.py`, `store.py` validate, `api/scenes.py` `SceneIn`, `player.py`)

- `SceneRoom` gets `bass`, `treble` and `loudness`, each `int | None` / `bool | None`,
  default None ("leave as is").
- `Scene` / `SceneDraft` get:
  - `crossfade: bool | None = None`
  - `sleep_timer_min: int | None = None` (1–1439)
- Scenes are stored as JSON, so no migration is needed. Old rows load with None.
- `play_scene` order:
  1. regroup
  2. per room: volume, then EQ if any EQ field is set
  3. source
  4. play mode, then crossfade if set
  5. sleep timer if set
- One room's EQ failing (`SoCoException`, unavailable) is logged and skipped. The scene
  still plays (anti-goal 3).

### Automations

- New action module `automations/actions/sound.py` with `SPECS`:
  - `sleep_timer`: "Sleep timer". Fields:
    - `rooms` (rooms, required)
    - `minutes` (number, required, 0 = off)

    It applies to the groups those present rooms belong to.
- Register it in `actions/__init__.py` next to the others.

### Web (`web/`) and client (`packages/client`)

- Client: `setCrossfade(groupId, on)`, `setSleepTimer(groupId, minutes | null)` and
  `setRoomEq(roomId, eq)`, plus the new fields in the `Room` / `Group` types.
- Now playing:
  - A "Sleep timer" button opens a small sheet with Off / 15 / 30 / 45 / 60 / 90 min.
  - While a timer runs, the button shows the time left (for example "23 min").
  - A crossfade toggle sits next to shuffle/repeat, or in the same overflow area,
    whichever fits the current layout.
- Volume panel: each room row gets an "EQ" disclosure with:
  - bass and treble sliders (−10..10, step 1);
  - a loudness switch;
  - a "Reset" button that sets 0 / 0 / on.
- Scene editor:
  - Crossfade as three options: leave / on / off.
  - Sleep timer as a select: leave / 15 / 30 / 45 / 60 / 90 / 120 min.
  - A collapsed "EQ" part per room (leave / set). When set, it shows the same controls as
    the volume panel.
- Copy rules: sentence case and short labels, as in the rest of the app.

### Home Assistant (`custom_components/roomencore/`)

- Services, all on a room `entity_id` (media_player) like the other actions:
  - `set_sleep_timer` (`minutes` 0–1439; 0 clears it). Uses `_group_of`.
  - `set_crossfade` (`enabled` bool). Uses `_group_of`.
  - `set_eq` (optional `bass`, `treble`, `loudness`). Applies to the room itself.
- Add them to `services.yaml`, `strings.json` and the translations.
- Media player extra state attributes: `sleep_timer_remaining` (seconds, computed from
  `sleep_timer_s`/`sleep_timer_at`, None when off), `crossfade`, `bass`, `treble`,
  `loudness`.
- `policy.py` rows for the three routes, not admin-only (they are playback controls, like
  volume).
- `MIN_SERVER` → 0.8.0.
- The card reads `/state` through the proxy, so the new fields reach it without card code.
  The card UI controls are left for the "small HA cards" item.

### Tests (TDD, FakeBackend only)

- **Backend fake**:
  - set/get of each value;
  - range errors;
  - unknown ids.
- **SoCo backend** (with the existing SoCo test doubles):
  - set calls the right SoCo API;
  - the cache merges into state without extra calls on an event refresh.
- **API**:
  - each route returns 204;
  - validation returns 400/422;
  - unknown ids return 404;
  - no token returns 401.
- **Scenes**:
  - an old JSON scene still loads;
  - validation;
  - `play_scene` order;
  - a scene that leaves the new fields unset calls none of the new backend methods;
  - one room's EQ failing does not stop the scene.
- **Automation**: the sleep timer action, with "none present" handled like the other
  room actions.
- **Web**: the existing component test setup for the sleep timer sheet, the EQ controls
  and the scene editor's round trip.
- **HA**:
  - the services call the right routes;
  - the attributes;
  - the policy rows.

## Left to the builder

- Where the 60 s sound-settings timer lives (`_poll_loop` or its own task), and the cache's
  exact shape.
- How the now-playing layout fits the two controls on a phone width.
- Whether HA `set_eq` takes several entity_ids. One is enough.

## Settled after a builder read the spec

1. **Crossfade and sleep timer apply whatever the source** (none, radio or queue).
   `play_scene` is restructured so its early returns don't skip them. Both are best-effort:
   a failure is logged and the scene carries on, like EQ.
2. **The sleep timer is set last**, after `play_now`, so starting playback can't reset it.
3. **Ranges.** Scene `sleep_timer_min` is 1–1439 (0 is not a valid scene value; "leave" is
   None). The API and the HA action take 0–1439, 0 = off. The scene editor shows a stored
   value outside its presets as an extra "N min" option instead of dropping it.
4. **The group cache is keyed by coordinator uid**, which is the group id. Sonos keeps the
   timer and crossfade on the coordinator, so a new group reads its coordinator's values.
   Stale entries for groups that no longer exist are harmless and are dropped on the next
   full read.
5. **HA exposes `sleep_timer_end`** (ISO datetime, `sleep_timer_at + sleep_timer_s`, None
   when off) instead of a remaining-seconds attribute, so the attribute doesn't go stale
   between state pushes. The web counts down from `sleep_timer_s`/`sleep_timer_at` the way
   `web/src/progress.ts` does for position.
6. **`set_*` updates the cache, then goes through the normal refresh path**, so
   `state_changed` reaches every client.
7. **HA `set_eq` needs at least one of** `bass`, `treble`, `loudness`
   (`cv.has_at_least_one_key`).
8. **No "capture current as scene"** exists, so nothing needs to snapshot the new values.
9. **`Room.eq_supported: bool = True`.** Set to False when the EQ read fails as
   unsupported; the UI hides the EQ disclosure for that room and `set_room_eq` on it
   raises `InvalidRequest`.
