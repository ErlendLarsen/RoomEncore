# RoomEncore — notes for agents

Local controller server for Sonos speakers + web app + Home Assistant integration. Apache-2.0.

- Spec (authority): `docs/specs/2026-11-17-roomencore-design.md`
- Plans: `docs/superpowers/plans/` · Spike findings: `docs/spikes/`
- Execution ledgers (git-ignored): `.superpowers/sdd/<plan>/progress.md` — check before redoing work.

## Layout
- `server/` Python server (FastAPI, SoCo). `src/roomencore/`, tests in `server/tests/`.
- `web/` (app; HA cards in `web/src/card/`, built with `vite.card.config.ts`, guide in `docs/guides/dashboard-cards.md`), `packages/client/`, `custom_components/roomencore/` (HA integration).
- `docker/`, `addon/roomencore/`, `repository.yaml` (HA add-on store), `spike/` (throwaway, never imported).

## Commands (run in `server/`)
- Tests: `uv run pytest -q` · Lint: `uv run ruff check` · Run with fake speakers: `ROOMENCORE_FAKE=1 ROOMENCORE_DATA_DIR=./.data uv run python -m roomencore`
- Regenerate API spec: `uv run python -m roomencore.openapi_export` (a test fails when it's stale)

## Rules
- We never stream audio; speakers play from the service. The queue is the Sonos queue.
- API under `/api/v1`, bearer token on everything except `/health`. Positions 0-based, volumes 0–100.
- Tests use `FakeBackend`, never real speakers. Real-speaker checks are manual and muted/low volume.
- Name: RoomEncore / `roomencore`. "Sonos" only descriptively. Don't copy Sonify or Spotify assets/branding.
- Keep files small and single-purpose. TDD: failing test first.
- Public repo: nothing personal in tracked files (docs, specs, plans, tests, commits). No owner name, email, room or speaker names, speaker models, `RINCON_` ids of real devices, HA dashboard names, resource ids, `/Volumes/...` paths or HA deploy steps. RoomEncore works with any Sonos setup and any HA dashboards, so write examples generically (Living Room, Kitchen, `192.168.1.x`). Personal notes, handoffs, deploy steps and away-decision logs go in git-ignored `.superpowers/private/` or `.claude/`. Commit as the GitHub noreply email, never a personal one.
- Any list backed by a limited or paged query (search, library, a playlist or folder, the guest search) loads its next page by itself when scrolled toward the end, with `<re-more>` (`web/src/views/more-sentinel.ts`); never a bare Show more button. Providers must return `next` cursors and accept them in `search`.
- Git: start each change on a short-lived branch from fresh `main`; open a PR, squash-merge it, delete the branch. Use a worktree only for work in parallel and remove it (`git worktree remove`) when its PR merges. Never push to `main`.
- Simple code: the smallest change that solves it; no new abstraction or dependency without a stated reason.
- UI: every view handles empty, loading and error states and is checked at phone, iPad, desktop and Duo sizes, light and dark, before it is called done.
- Docs are part of every change, not a later task. A change to the API, an HA entity/action/card, a setting or a user-facing flow updates the matching doc in `docs/` in the same PR (`docs/README.md` is the entry point; API changes go in `docs/api.md`): exact request/response shapes, a field table, copy-paste examples, error cases. A PR that changes behaviour without its doc update is not done.
