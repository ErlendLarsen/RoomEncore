# 8a.1 Docs — design

Date: 2026-11-26 · Roadmap item 8a.1 · Decisions 111–115

## Intent

RoomEncore has 79 REST routes, a websocket and an HA integration, but its docs are spread
over `README.md`, `docs/integration.md` (its "Server REST API summary" lists routes only) and
the specs. A developer or an AI agent can't call the API from the docs alone. The aim is a
complete reference and a set of user guides, written in the decision 83 style (exact
request/response shapes, field tables, copy-paste examples, error cases), that **can't quietly
go stale**. The `CLAUDE.md` rule (docs in the same PR) is the habit; the tests below are the
guard.

## Goals

- Every route and websocket message is documented, with an example and its errors.
- A machine-readable spec agents and tools can load (`docs/api/openapi.json`).
- Short task guides for the owner and other users: install, accounts, scenes, automations,
  dashboard cards.
- One index (`docs/README.md`) to find everything.
- CI fails when a route is added without a doc section, or the OpenAPI file is out of date.

## Non-goals

- No docs site (MkDocs etc.). Plain Markdown, read on GitHub.
- No new `response_model`s on routes just to improve the generated schema. Response shapes go
  in `api.md` by example.
- No changes to API behaviour.
- Specs, plans and the decisions log stay where they are; they are history, not docs.

## Anti-goals

- Two places describing the same thing that drift apart. Each fact has one home; the rest link.
- Docs a test can't check passed off as "complete".

## Approaches

- **A. Hand-written only.** Best to read, but nothing stops drift; 79 routes is a lot to keep
  in step by hand.
- **B. Generated only** (FastAPI OpenAPI, Swagger page). Always current, but our routes mostly
  return plain dicts, so the schema has no response shapes, examples or error cases. Fails
  decision 83.
- **C. Hybrid (picked by the owner).** Commit the generated OpenAPI file and test that it's
  fresh; hand-write `api.md` for examples, errors and websocket events, with a test that every
  route has a section. Guides are hand-written. Costs two small tests and a regeneration step.

## Design

**1. Generated spec.** `server/scripts/export_openapi.py` builds the app with `create_app`
and `FakeBackend` (as tests do) and writes `app.openapi()` to `docs/api/openapi.json`, sorted
keys, 2-space indent, trailing newline. `server/tests/test_docs_openapi.py` builds the same
dict and compares it with the file; on mismatch it fails with "run
`uv run python scripts/export_openapi.py`". The app version is masked in the comparison so a
release bump doesn't fail it (decision 112).

**2. Hand-written reference, `docs/api.md`.** Sections:
- Basics: base URL, bearer token (`/health` is open), 0-based positions, volumes 0–100,
  error body shape and status codes used.
- One `###` heading per route, exactly `### METHOD /api/v1/path` (path params as in FastAPI,
  e.g. `{group_id}`), grouped under `##` by area (rooms/groups, playback, queue, music,
  library, media, scenes, automations, history, settings, art). Each: one-line purpose, a
  field table for params/body, a `curl` example, an example response, errors.
- Websocket `/api/v1/ws`: connect + auth, `ping`/`pong`, and one `###` per server message type
  (`state`, `queue_changed`, `track_changed`, `source_changed`, `playlist_changed`,
  `scenes_changed`, `settings_changed`, `automations_changed`, `automation_ran`,
  `music_accounts_changed`, `notice`, `error`) with an example payload.

`server/tests/test_docs_api.py` (decision 113):
- lists the app's routes (method + path, skipping HEAD/OPTIONS and FastAPI's own docs routes)
  and fails naming every one with no matching heading in `api.md`; also fails on headings for
  routes that no longer exist;
- collects the `"type": "<name>"` literals sent from the server's websocket code and fails on
  any without a `### <name>` heading in the websocket section.

**3. Guides, `docs/guides/`.** `install.md` (add-on, Docker, local dev), `accounts.md`
(Spotify, Apple Music, Sonos-linked services), `scenes.md`, `automations.md` (incl. away
mode, TV ungroup, templates, the presence blueprint), `dashboard-cards.md` (the panel, small
cards, media card). Each is task-first: what you'll get, steps, troubleshooting. Content
already in `README.md`/`integration.md` moves here rather than being copied (decision 114).

**4. Index and links.** `docs/README.md` lists reference (api.md, openapi.json,
integration.md), guides, and project docs (roadmap, decisions, specs, backlog). Root
`README.md` keeps the pitch, a 5-line quick start and links to `docs/README.md`.
`docs/integration.md` stays the HA reference (entities, actions, WS commands, route policy,
cards); its "Server REST API summary" becomes a link to `api.md` (decision 115).

**5. Agent notes.** `CLAUDE.md` (already has the docs rule) gains the regenerate command and
names `docs/README.md` as the docs entry point.

## Decisions

- 111. Docs are hybrid: generated `docs/api/openapi.json` plus hand-written `docs/api.md` and
  guides. Undo: drop the export script and its test.
- 112. The OpenAPI freshness test ignores `info.version`. Undo: compare the whole dict.
- 113. A test requires a `### METHOD path` heading per route and a heading per websocket
  message type. Undo: delete `test_docs_api.py`.
- 114. Each fact has one home; guides take over user content from `README.md`. Undo: restore
  the old README.
- 115. `integration.md` stays the HA reference; its REST summary links to `api.md`. Undo:
  restore the summary list.

## Left to the builder

- Exact grouping and order of `api.md` areas; which error codes each route really returns
  (read the route code, don't guess).
- Guide wording and length; screenshots are not needed.
- Plan split (5 tasks at most), e.g. export + test → api.md part 1 + coverage test → api.md
  part 2 + websocket → guides → index/README/integration/CLAUDE.md.
