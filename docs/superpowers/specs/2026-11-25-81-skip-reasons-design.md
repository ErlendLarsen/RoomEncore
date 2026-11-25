# 8.1 Skip reasons in the run log — design

Roadmap item 8, slice 8.1. Decisions 89–93.

## Problem

When a trigger fires but a guard stops the automation, nothing is recorded. "Why didn't my
wake-up run?" has no answer. The run log (`GET /automations/{id}/runs`) exists, but the app
never shows it; the list only shows the last failure.

## Server

**Schema.** One migration: `ALTER TABLE automation_runs ADD COLUMN skipped TEXT`. A row
with `skipped` set is a skip; its `ok` is false and `error` is null.

**Store** (`automations/store.py`):
- `add_skip(id, trigger, reason, at)` inserts a skip row.
- Trimming keeps the newest 50 runs and, separately, the newest 50 skips per automation,
  so a chatty trigger never pushes real runs out (decision 91).
- `runs(id)` returns the newest 50 rows of both kinds, each as
  `{at, trigger, ok, error, skipped}` (`skipped` is null for real runs).
- `last_run(id)` ignores skips, so the list's failure line and the HA switch attribute
  keep their meaning (decision 92).

**Engine** (`Engine._fire`): when a trigger fires and a guard stops it, record a skip:
- cooldown: `"cooldown, 42 s left"` (seconds rounded up);
- conditions: `"condition not met: <label>"` naming the first failing condition, using the
  registry label (e.g. "Between times").

Not logged (decision 90): the loop guard (already running, or the 2 s settle after a run).
Those are echoes of the automation's own actions and would bury real entries. Disabled
automations aren't evaluated, so they log nothing. Manual/API runs ignore guards, as today.
Skips send no WebSocket event. Slice 8.3 adds `"away mode"` as another reason.

## Web app

A small `re-run-log` element (`web/src/views/run-log.ts`) shown at the bottom of the
automation editor when editing an existing automation (decision 93). It loads
`api.automationRuns(id)` when the editor opens and lists the newest 20 rows:

| Row | Text |
| --- | --- |
| ran fine | "Ran" |
| ran, rooms skipped | "Ran · skipped unavailable rooms: Kitchen" |
| failed | "Failed: <error>" |
| skipped | "Skipped: <reason>" |

Each row also shows the local time (`Mon 07:00`) and the trigger type. Empty: "No runs
yet." Load error: "Couldn't load the run log." The client `Run` type gains
`skipped?: string | null`.

## Out of scope

The HA panel copy of the web app is rebuilt at release (8.6). No HA entity changes. No
skip collapsing beyond the separate cap.

## Tests

Store: skip rows, separate caps, `last_run` ignores skips, migration on an existing db.
Engine (FakeBackend): cooldown and condition skips are logged with reasons; loop-guard
skips and manual runs are not. API: `/runs` includes `skipped`. Web: the four row kinds,
empty and error states, and that a new automation shows no log.
