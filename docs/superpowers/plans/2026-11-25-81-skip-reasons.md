# 8.1 Skip reasons — plan

Spec: `docs/superpowers/specs/2026-11-25-81-skip-reasons-design.md`. Branch `feat/8.1-skip-reasons`.
TDD every task: failing test first. Server commands in `server/`: `uv run pytest -q`, `uv run ruff check`.

## Task 1 — Store and schema

Files: `server/src/roomencore/db.py`, `server/src/roomencore/automations/store.py`,
`server/tests/test_automation_store.py`.

- Append migration `ALTER TABLE automation_runs ADD COLUMN skipped TEXT`.
- `add_skip(id, trigger, reason, at)`: insert `ok=0, error=NULL, skipped=reason`.
- Trim per kind: `add_run` trims real runs (`skipped IS NULL`) to 50, `add_skip` trims
  skips to 50. One private helper.
- `runs()` returns `{at, trigger, ok, error, skipped}`; `last_run()` filters `skipped IS NULL`.
- Tests: skip row shape; 60 skips leave all real runs; caps of 50 each; `last_run` ignores a
  newer skip; `delete` removes skips too; an existing v-current db gains the column.

## Task 2 — Engine logs skips

Files: `server/src/roomencore/automations/engine.py`, `server/tests/test_automation_engine.py`,
`server/tests/test_rest_automations.py`.

- In `_fire`: loop guard returns silently. Cooldown → `add_skip(..., f"cooldown, {ceil(left)} s left")`.
  First failing condition → `f"condition not met: {spec.label}"`. Use `self._now().timestamp()`.
- Tests (FakeBackend / existing harness): cooldown skip logged with reason; condition skip names
  the label; loop-guard skip logs nothing; manual `run` logs no skip; `GET /runs` returns `skipped`.

## Task 3 — Web run log

Files: `packages/client/src/automations.ts` (`Run.skipped?: string | null`),
new `web/src/views/run-log.ts`, `web/src/views/automation-editor.ts` (add `automationRuns`
to its `Api` pick, render `<re-run-log>` when editing), new `web/test/run-log.test.ts`.

- `re-run-log` props: `api`, `automationId`; loads on set/open; shows newest 20 rows with
  local time (`Mon 07:00`), trigger type and status text per the spec table; "No runs yet." /
  "Couldn't load the run log."
- Style with existing tokens (muted text, small rows); keep the file small.
- Tests: four row kinds, empty, error, and that the editor for a new automation has no log.
- Run the web tests (`npm test` / vitest in `web/`) and the client typecheck.
