# 8.2 Duplicate an automation, and a test run — design

Roadmap item 8, slice 8.2. Decisions 94–98.

## Problem

Making a second automation like an existing one means building it again by hand. And the
editor has no way to try an automation: the list's play button runs the *saved* version, so
checking an edit means saving it first and then looking at the speakers. HA can run an
automation (`roomencore.run_automation`, the run button) but gets no result back.

## Server

**Duplicate.** `AutomationStore.duplicate(id)` creates a copy named `"<name> copy"` with
`enabled: false` (decision 95), through `create`, so the id is a fresh slug. Endpoint
`POST /automations/{id}/duplicate` → 201 with the new automation (same shape as create);
404 for an unknown id. It calls `store.automations_changed()`. Saving an automation
whose draft has no `enabled` keeps the stored value, so saving a disabled copy in the editor
keeps it disabled.

**Test run** (decision 94). `Engine.test(a: Automation) -> dict` runs `a`'s actions once,
ignoring enabled, cooldown and conditions, like a manual run. Before running it evaluates
every condition against the current state and reports it. Result:

```json
{"done": true, "ok": true, "error": null,
 "conditions": [{"type": "room_playing", "label": "Room is playing", "met": false}],
 "would_run": false}
```

- `would_run` is true when every condition is met (true with no conditions).
- An unsaved draft runs under the placeholder id `:draft`, which no saved automation can have.
- A test shares the loop guard with real runs of the same id. A test that overlaps a run can
  end the other's guard early. This gap already existed for manual runs and is accepted.
- `error` carries the "skipped unavailable rooms: …" note on an ok run, as the run log does.
- A test is **not logged** in the run log and sends **no** `automation_ran` event
  (decision 96): a draft is not a saved automation, and a test shouldn't fire HA
  automations that listen for runs.
- It waits at most `TEST_WAIT_S = 8` s (under HA's 10 s client timeout). If the actions are
  still going (a `wait` step, a fade), it answers `{"done": false, "ok": null, "error": null, …}`
  and the run carries on in the background (decision 97).

Endpoints:
- `POST /automations/test` with a draft body (the editor's unsaved version). Validated like
  create (400 on a bad draft). If the body has an `id` of a saved automation, the test runs
  under that id, so a `run_automation` step pointing at itself is still refused.
- `POST /automations/{id}/test` runs the saved automation; 404 for an unknown id.

## Web app (editor)

When editing an existing automation, a **Duplicate** button in the tools row next to Test now
calls `duplicateAutomation(id)`. It copies the saved version, not unsaved edits. The editor then shows the copy (fires `duplicated` with it; the
app refreshes the list and opens the copy).

A **Test now** button (new and existing automations, enabled when the draft is valid) sends
the current draft to `testAutomation(draft)`. Under it, a small note "Runs the real actions."
and, after a test, one result line:

| Result | Text |
| --- | --- |
| ok | "Test ran." (+ " Skipped unavailable rooms: …" when `error` is set) |
| failed | "Test failed: <error>" |
| not done | "Test still running." |
| request error | "Couldn't run the test." (or the server's 400 message) |

plus "Conditions met now." or "Wouldn't run now: <label of first unmet>" when there are
conditions. Client: `duplicateAutomation(id)`, `testAutomation(draft & {id?})`,
`testSavedAutomation(id)`, type `TestResult`.

## Home Assistant

- `roomencore.duplicate_automation` (target: `automation_id` or the automation's switch/button
  entity, like `run_automation`). Returns nothing; the new switch and button appear through the
  existing automations listener.
- `roomencore.test_automation` (same targets) calls `POST /automations/{id}/test` and returns the
  result as the service response (`SupportsResponse.ONLY`).
- Policy (decision 98): `POST /automations/{id}/duplicate` is admin (it creates, like
  `POST /automations`); `POST /automations/{id}/test` is not (it is a run, like `/run`);
  `POST /automations/test` is admin (draft editing).
- services.yaml, strings.json and translations/en.json get both actions.

## Out of scope

Testing a draft from HA (HA edits nothing). The HA panel copy is rebuilt at 8.6.

## Tests

Store: duplicate name/enabled/id, 404. Engine (FakeBackend): test runs actions, ignores guards,
reports conditions and `would_run`, logs nothing and sends no event, `done: false` after the
wait (injected sleep/short wait), self-reference refused under a saved id. REST: three
endpoints, 400/404. Web: vitest for both buttons and the result lines. HA integration tests:
both services, response shape, policy rows.
