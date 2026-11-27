# Rooms → Speakers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** rename "room" to "speaker" everywhere (except the product name RoomEncore), with no aliases.

**Architecture:** one PR, one commit per layer. Do a scripted find-and-replace, then fix by hand, then run the tests for that layer. Stored data migrates through a new SQL entry in `MIGRATIONS`.

**Tech stack:** Python/FastAPI (server), TS/Lit (client, web), HA custom component.

**Spec:** `docs/superpowers/specs/2026-11-27-speakers-rename-design.md`

## Global constraints
- Map the forms like this: `room`→`speaker`, `rooms`→`speakers`, `Room`→`Speaker`, `Rooms`→`Speakers`, `ROOM`→`SPEAKER`, and `room_id(s)`/`roomId(s)`→`speaker_id(s)`/`speakerId(s)`. Never touch `RoomEncore`, `roomencore` or `ROOMENCORE`.
- Don't use aliases or fallbacks for the old names.
- Don't edit `spike/` or the past entries in the `docs/superpowers/` specs and plans.
- Start once PR #62 is merged. Rebase this branch on `main` first.

## Review focus
- A scene or automation saved before the upgrade loads and runs after it (Task 1 test).
- HA actions with `speaker_id` work, and `room_id` is rejected as an unknown field (Task 4 test).
- Blueprints in `blueprints/` use the new field names.
- UI copy doesn't end up with odd phrases like "Speaker EQ" where the word should stay plural, or "Speakers in this speaker". Read every changed string.
- `web/` still talks to the renamed endpoints: grep for `/rooms` and expect no hits.

---

### Task 1: Server, with data migration
**Files:** `server/src/roomencore/**`, `server/tests/**`, `server/src/roomencore/db.py`
- [ ] Write a failing test `test_db_migrates_room_keys` in `server/tests/test_db.py`. It opens a DB at the previous `user_version` with a scene and an automation whose JSON bodies use `rooms`/`room_id`/`room_ids`, runs `open_db`, and asserts that the bodies now use `speakers`/`speaker_id`/`speaker_ids` and that `SceneStore.list()` decodes them.
- [ ] Run the rename script over `server/` (map above, excluding `roomencore`), and rename files whose names contain `room`.
- [ ] Append the SQL migration to `MIGRATIONS` (rewrite the JSON keys in scene and automation bodies).
- [ ] Run `uv run python -m roomencore.openapi_export`, then `uv run pytest -q`, then `uv run ruff check`. All three must pass.
- [ ] Commit `refactor(server)!: rename rooms to speakers`.

### Task 2: Client package
**Files:** `packages/client/src/**` and its tests.
**Consumes:** the routes and state from Task 1 (`/api/v1/speakers/{speaker_id}/…`, `state.speakers`).
- [ ] Rename, then run the package's tests and type check. They must pass.
- [ ] Commit `refactor(client)!: rename rooms to speakers`.

### Task 3: Web app
**Files:** `web/src/**` (including file renames such as `room-switcher.ts` → `speaker-switcher.ts`) and its tests.
- [ ] Rename, read every changed UI string, and run the web tests and type check. They must pass. `grep -rn "/rooms" web/src` should give no hits.
- [ ] Commit `refactor(web)!: rename rooms to speakers`.

### Task 4: HA integration and blueprints
**Files:** `custom_components/roomencore/**` (`services.yaml`, `strings.json`, `translations/`), `blueprints/**`, `integration-tests/**`
- [ ] Write a failing test that calls an action with `speaker_id` and expects it to succeed, then calls it with `room_id` and expects a schema error.
- [ ] Rename. Set `MIN_SERVER = "0.14.0"` in `const.py`. Entity unique IDs stay the same.
- [ ] Run the integration tests. They must pass.
- [ ] Commit `refactor(ha)!: rename rooms to speakers`.

### Task 5: Docs and versions
**Files:** `docs/**` (not past specs and plans), `README.md`, `addon/roomencore/config.yaml`, `server/pyproject.toml`, `custom_components/roomencore/manifest.json`
- [ ] Update `docs/api.md`, the guides and the wording in the main spec. Add a "Breaking: rooms renamed to speakers" note to the add-on changelog that lists the renamed HA action fields.
- [ ] Bump all three versions to `0.14.0`. Run `uv run pytest -q`, which includes the docs guard tests.
- [ ] Commit `docs!: rooms renamed to speakers; 0.14.0`.
