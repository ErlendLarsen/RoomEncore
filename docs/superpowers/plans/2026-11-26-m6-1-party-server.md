# M6.1 Party server — plan

Spec: `docs/superpowers/specs/2026-11-26-m6-party-queue-design.md` (sections "Party model" and
"API"). Branch `feat/m6.1-party-server`. All commands in `server/`. TDD: failing test first,
`FakeBackend` only. Keep files small (one concern each). Each task ends with
`uv run pytest -q` and `uv run ruff check` green and one commit.

## Task 1 — Party store and limit rules

- `src/roomencore/party/store.py`: `PartyStore(conn)` on the shared SQLite connection
  (see `settings/store.py`, `scenes/store.py` for table style). Tables `party` (single row),
  `party_guests`, `party_requests`. Methods: `get()`, `start(group_id, service, approval,
  max_waiting, max_total)` (replaces any party, new code via `secrets.token_urlsafe(16)`),
  `update(**settings)`, `stop()` (deletes all), `rotate_code()`, `add_guest(name) -> (guest,
  token)` (store `sha256(token)` only), `guest_by_token(token)`, `set_blocked(id, bool)`
  (blocking rejects that guest's pending requests), `add_request(...)`, `set_status(id, s)`,
  `requests(limit=100)` newest first, `guest_requests(guest_id)`.
- `src/roomencore/party/model.py`: frozen dataclasses `Party`, `Guest`, `PartyRequest` with
  `to_json()`.
- `src/roomencore/party/limits.py`: pure `check(party, mine, upcoming_uris)` raising
  `LimitReached(kind, limit)`; waiting = pending + queued whose `uri` is in `upcoming_uris`
  (queue items after the current position); total = pending + queued.
- Errors in `errors.py`: `LimitReached` → 422 with code from the instance
  (`limit_waiting` / `limit_total`; extend `error_code` to allow a per-instance code),
  `Blocked` → 403 `blocked`, `RateLimited` → 429 `rate_limited`.
- Tests: `tests/test_party_store.py`, `tests/test_party_limits.py`.

## Task 2 — Join, guest auth, rate limiter, public_url

- `src/roomencore/party/ratelimit.py`: `SlidingLimiter(max, per_s, clock=time.monotonic)`
  keyed by string; `hit(key) -> bool`.
- `src/roomencore/api/party_public.py`: `POST /party/join {code, name}` on the **public**
  router; name trimmed 1–30; wrong code or no party → 404 `not_found`; limiter 10/min per
  `request.client.host` → 429. Returns `{token, guest: {id, name}}`. Emits party_changed (task 3).
- `src/roomencore/party/guest_auth.py`: dependency `require_guest(request) -> Guest`
  reading the Bearer header; unknown → 401 `unauthorized`; blocked → 403 `blocked`. The
  API token is not a guest token, and a guest token fails `require_token`.
- `SettingsStore.public_url()/set_public_url()`, `PUT /settings/public-url {url|null}`
  (validate http/https, strip trailing `/`, no path, query or fragment), `public_url` in
  `GET /settings`; sends `settings_changed`.
- Wire `PartyStore` into `create_app` (`app.state.party`).
- Tests: `tests/test_rest_party_join.py`, extend `tests/test_rest_settings.py`.

## Task 3 — Host routes and party_changed

- `src/roomencore/api/party.py` on the protected router: `GET/PUT/DELETE /party`,
  `POST /party/code`, `POST /party/requests/{id}/approve` (409 `invalid_request`-style
  conflict if not pending: add `Conflict` error → 409 `conflict`), `.../reject`,
  `DELETE /party/requests/{id}`, `PUT /party/guests/{id} {blocked}`. Shapes exactly as spec.
  `PUT /party` validates `group_id` exists in the state store (404) and `service` is a
  registry provider with SEARCH (400). `join_url` = (`public_url` or `str(request.base_url)`
  stripped of `/`) + `/party#c=<code>`.
- Approve queues with `play_ref(..., mode="end")` and runs the returned work (see
  `api/queue.py` `/items`), status → `queued`. Remove: find the first queue item after the
  current position whose uri matches, `backend.queue_remove`, status → `removed`.
- `StateStore.party_changed()` + `PartyChanged` event; ws sends `{"type": "party_changed"}`.
  Call it on every party/guest/request change (join included).
- Tests: `tests/test_rest_party.py`, extend `tests/test_ws.py`.

## Task 4 — Guest routes

- `src/roomencore/api/guest.py`, router prefix `/guest`, on the public router with
  `Depends(require_guest)`: `GET /guest/party`, `GET /guest/search?q=&limit=` (≤25, calls
  `search_all(..., kinds=["track"], providers=[party.service])`, flatten to
  `{items:[{ref,title,artist,album,art}]}`), `POST /guest/requests {ref}`.
- Request flow: no party → 404; resolve the ref through the registry; it must be a track
  whose provider is the party's service (else 400 `invalid_request`); read the live queue
  (`backend.get_queue` + group state's current position) for upcoming uris; `limits.check`;
  approval on → `pending`; off → queue at end (same helper as approve) → `queued`. 201.
- `now_playing` from the group's state (title, artist, art).
- Tests: `tests/test_rest_guest.py`: happy path auto-queue, approval pending, waiting limit
  then freed when the song plays (advance the fake queue position), total limit, blocked
  403, guest token on `/api/v1/state` → 401, API token on `/guest/party` → 401, wrong
  service ref → 400.

## Task 5 — Docs and OpenAPI

- `docs/api.md`: a "Party" section (host routes, join, guest routes, `PUT
  /settings/public-url`) with request/response shapes, field tables, curl examples, error
  cases; add `party_changed` to the websocket events; add the new error codes to Errors; add
  to Contents. Keep `tests/test_docs_api.py` passing (it checks every route has a heading).
- `docs/guides/party.md`: host guide (start, share the QR, approve, limits, block, end, set
  the public URL when on localhost or HA ingress). Link it from `docs/README.md`.
- `uv run python -m roomencore.openapi_export`; full test run; commit.
