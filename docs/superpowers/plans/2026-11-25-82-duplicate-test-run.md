# 8.2 Duplicate and test run — plan

Spec: `docs/superpowers/specs/2026-11-25-82-duplicate-test-run-design.md`. Branch `feat/8.2-duplicate-test-run`.
TDD every task: failing test first. Server commands in `server/`: `uv run pytest -q`, `uv run ruff check`.

## Task 1 — Duplicate (server)

Files: `server/src/roomencore/automations/store.py`, `server/src/roomencore/api/automations.py`,
`server/tests/test_automation_store.py`, `server/tests/test_rest_automations.py`.

- `AutomationStore.duplicate(id) -> Automation`: copy of `get(id).to_dict()` minus `id`, name
  `"<name> copy"`, `enabled: False`, through `create` (fresh slug). NotFound for unknown id.
- `POST /automations/{aid}/duplicate` → 201, `_out(...)`, `store.automations_changed()`.
- Tests: name, disabled, new id, same triggers/conditions/actions/cooldown, original untouched,
  404, copy of a copy gets a unique id.

## Task 2 — Test run (server)

Files: `server/src/roomencore/automations/engine.py`, `server/src/roomencore/api/automations.py`,
`server/tests/test_automation_engine.py`, `server/tests/test_rest_automations.py`.

- `_execute(a, trigger, log=True)`: with `log=False` skip `add_run` and `automation_ran`.
- `Engine.test(a, wait=TEST_WAIT_S) -> dict`: condition report (`type`, `label`, `met`) from
  `store.snapshot()` / `_now()`, `would_run = all(met)`. Start `_execute(a, "test", log=False)` as a
  tracked task (`self._runs`), `asyncio.wait({task}, timeout=wait)` (use `asyncio.shield`-free
  wait so the task keeps running); done → `ok`/`error` from the RunResult, else `done: False`.
- `POST /automations/test` (draft body; `AutomationStore.validate`; if body `id` names a saved
  automation use it, else a placeholder id like `"draft"`; build `Automation`) and
  `POST /automations/{aid}/test` (saved; 404). Both 200 with the result dict.
- Tests: runs actions on FakeBackend; ignores disabled/cooldown/conditions but reports them;
  `would_run`; no run-log row and no `automation_ran` event; slow action → `done: False` with a
  tiny wait, and it still finishes later; self-reference under a saved id fails with an error;
  REST 400 bad draft, 404 unknown id.

## Task 3 — Client + web editor

Files: `packages/client/src/api.ts`, `packages/client/src/automations.ts` (types),
`web/src/views/automation-editor.ts`, `web/src/app-root.ts`, `web/test/automations.test.ts`
(or a new `web/test/automation-test-run.test.ts`).

- Client: `duplicateAutomation(id)`, `testAutomation(draft)`, `testSavedAutomation(id)`, `TestResult`.
- Editor: Duplicate (editing only) → fires `duplicated` with the copy; app refreshes list and opens it.
  Test now (needs a valid draft; sends `id` when editing) → result line + conditions line per spec
  table, "Runs the real actions." note. Keep the file small; split a `test-result` helper if needed.
- Tests: both buttons call the API, result lines for ok / failed / not done / request error /
  conditions met / unmet; Duplicate hidden for a new automation.

## Task 4 — Home Assistant

Files: `custom_components/roomencore/services.py`, `policy.py`, `services.yaml`, `strings.json`,
`translations/en.json`, `integration-tests/tests/test_automations.py` (and policy tests).

- `duplicate_automation` (POST `/automations/{id}/duplicate`) and `test_automation`
  (POST `/automations/{id}/test`, returns JSON, `SupportsResponse.ONLY`), targets like `run_automation`.
- Policy rows: duplicate admin, `{ID}/test` non-admin, `/automations/test` admin.
- Tests: both services hit the right path, response returned, policy rows.

## Task 5 — Review

One opus review of the branch diff against the spec; fix findings.
