# Spotify Discover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** add Spotify shelves to Discover from the Sonos-linked Spotify.

**Architecture:** `SmapiProvider.discover()` builds the shelves from SMAPI containers, a new route returns them, and `DiscoverView` renders them after Radio.

**Tech stack:** Python/FastAPI/SoCo, TS/Lit.

**Spec:** `docs/superpowers/specs/2026-11-27-spotify-discover-design.md`

## Global constraints
- The route is `GET /api/v1/music/{provider}/discover` → `{shelves: Shelf[]}`, in the same JSON shape as `/music/{provider}/home`.
- The shelf order and titles are exactly: Made for you, Your mixes, Popular playlists, Charts, New releases, Genres and moods.
- Tests use fakes, never the real Spotify link.

## Review focus
- The link is expired (`NeedsLink`): the route returns 409/auth-expired as other provider routes do, and Discover still shows Radio (Task 3 test).
- One container fails or is missing: the other shelves still return (Task 1 test).
- A provider without `discover` returns 404 or an empty list, never 500 (Task 2 test).
- A genre tile opens its playlists, and an empty category shows the empty state.

---

### Task 1: `SmapiProvider.discover()` and `children()`
**Files:** `server/src/roomencore/music/providers/smapi_provider.py`, `server/tests/test_smapi_provider.py`
**Produces:**
- `async def discover(self) -> list[Shelf]`, with `section="discover"`.
- `async def children(self, ref: str, cursor: str | None = None) -> Page` for `spotify:category:…` refs.
- [ ] Write failing tests with a fake service:
  - the shelves come back in the order and with the titles above;
  - "Your mixes" keeps only ids starting `37i9dQZ`;
  - genres are items of kind `shelf`;
  - a container that raises is skipped;
  - `children` of a category returns its playlists.
- [ ] Implement the two methods using the existing `service.containers`/`browse`. Run `uv run pytest -q`; it must pass.
- [ ] Commit `feat(server): spotify discover shelves`.

### Task 2: Route
**Files:** `server/src/roomencore/api/music_v2.py`, its tests, `docs/api.md`, `docs/api/openapi.json`
**Consumes:** `discover()` from Task 1.
- [ ] Write a failing test: `GET /music/spotify/discover` returns `{shelves: [...]}`, and a provider without `discover` returns `{shelves: []}`.
- [ ] Add the route, document it in `docs/api.md` (shape, example, errors) and run `uv run python -m roomencore.openapi_export`. `uv run pytest -q` must pass.
- [ ] Commit `feat(api): music discover route`.

### Task 3: Discover view
**Files:** `packages/client/src/api.ts` (`discover(provider: string): Promise<Shelf[]>`), `web/src/views/discover-view.ts` (`load()`, `render()`), the web tests, `docs/guides/web-app.md`
- [ ] Write a failing test: the Spotify shelves render after Radio in order, and a rejected `discover` still shows Radio.
- [ ] Call `discover` for each connected provider, add the shelves, and update the empty state copy. Run the web tests and check it in the preview.
- [ ] Commit `feat(web): spotify shelves on discover`.
