# M1 Server Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A RoomEncore server in Docker that discovers the Sonos household, keeps a live event-driven state, and exposes playback, volume, grouping and queue control over an authenticated REST + WebSocket API.

**Architecture:** FastAPI app over a `SonosBackend` interface. The real backend uses SoCo, with UPnP events and polling fallback. A fake backend drives all automated tests. A `StateStore` holds the household model and pushes changes to WebSocket clients. The music layer (search/browse) is not part of M1. `enqueue` takes a URI plus optional DIDL metadata, so the M3 music layer can plug in.

**Tech Stack:** Python 3.12+, uv, FastAPI, uvicorn, SoCo (with `soco.events_asyncio`), pytest, pytest-asyncio, httpx, ruff. Docker (multi-arch), GitHub Actions, GHCR.

**Spec:** `docs/specs/2026-11-17-roomencore-design.md`

## Global Constraints

- Name `RoomEncore`; Python package, Docker image, HA domain: `roomencore`. "Sonos" only descriptively. README states: "Not affiliated with Sonos, Inc."
- Licence Apache-2.0 for all code. Only permissive dependencies (MIT/BSD/Apache).
- We never stream audio. Speakers always play from the source.
- The queue is the Sonos queue. No server-side queue copy is the source of truth.
- Freshness: transport, now playing, volume, grouping and queue changes are event-driven with a ≈1 s target. If a speaker's subscription fails, poll that speaker every 5 s and keep retrying the subscription.
- Auth: every `/api/v1/*` route except `/api/v1/health` needs `Authorization: Bearer <token>`. WebSocket takes `?token=`.
- Docker runs with `network_mode: host` (UPnP callbacks). Default port **8584**. Data dir `/data`.
- All API positions are **0-based**. All volumes are integers **0–100**.
- GitHub owner for GHCR and add-on image: ask the user at Task 9. It is unknown at planning time.

## Review Focus

1. A speaker goes offline mid-command → API returns 502 `speaker_error`, the room shows `available: false` in state, and the server keeps running (Task 5).
2. A client uses a group id that changed after regrouping → 404 `not_found`, not a crash or a wrong speaker (Task 5).
3. UPnP subscriptions fail (Docker without host network, VLANs) → polling fallback keeps state updating (Task 8).
4. The queue is changed in Sonify while a client is viewing it → `queue_version` increments and a `queue_changed` WS message is sent (Task 7).
5. Out-of-range input: volume 101 → 422; queue position ≥ total → 400 `invalid_request` (Tasks 5, 6).

---

## File Structure

```
LICENSE  README.md  CLAUDE.md  .gitignore  repository.yaml
.github/workflows/ci.yml
docker/Dockerfile  docker/compose.example.yml
addon/roomencore/config.yaml  addon/roomencore/DOCS.md
server/pyproject.toml
server/src/roomencore/
  __init__.py  __main__.py  config.py  errors.py  model.py  state.py  auth.py  app.py
  api/__init__.py  api/rest.py  api/queue.py  api/ws.py
  sonos/__init__.py  sonos/backend.py  sonos/fake.py  sonos/mapping.py  sonos/soco_backend.py
server/tests/
  conftest.py  test_health.py  test_state.py  test_fake_backend.py  test_auth.py
  test_rest_control.py  test_rest_queue.py  test_ws.py  test_mapping.py  test_soco_backend.py
```

---

### Task 1: Repo scaffold and health endpoint

**Files:**
- Create: `LICENSE` (Apache-2.0 full text), `README.md`, `CLAUDE.md`, `.gitignore`, `server/pyproject.toml`, `server/src/roomencore/{__init__,__main__,config,app}.py`, `server/tests/{conftest,test_health}.py`

**Interfaces:**
- Produces: `roomencore.__version__ = "0.1.0"`; `Settings` (frozen dataclass) with `data_dir: Path = Path("/data")`, `host: str = "0.0.0.0"`, `port: int = 8584`, `token: str | None = None`, `poll_interval_s: float = 5.0`, `log_level: str = "info"`, and `Settings.from_env() -> Settings` reading `ROOMENCORE_DATA_DIR`, `ROOMENCORE_HOST`, `ROOMENCORE_PORT`, `ROOMENCORE_TOKEN`, `ROOMENCORE_POLL_INTERVAL`, `ROOMENCORE_LOG_LEVEL`; `create_app(settings: Settings, backend: SonosBackend | None = None) -> FastAPI` (backend wiring is added in Task 5). `python -m roomencore` runs uvicorn with `Settings.from_env()`.

- [ ] **Step 1:** `git init`. Write `CLAUDE.md` (≤ 40 lines): a pointer to the spec and plans, repo layout, `cd server && uv run pytest`, `uv run ruff check`, the rules from Global Constraints. Write `README.md`: one paragraph, install placeholder, the non-affiliation line. `.gitignore`: Python, Node, `spike/.tokens/`, `.env`.
- [ ] **Step 2: Write the failing test** `test_health_returns_ok_and_version`: `GET /api/v1/health` → 200, `{"status": "ok", "version": "0.1.0"}`, with no auth header.
- [ ] **Step 3:** Run `cd server && uv run pytest tests/test_health.py -v`. Expected: FAIL (import error).
- [ ] **Step 4:** Implement `config.py`, `app.py` (`create_app` + health route under `/api/v1`), `__main__.py`.
- [ ] **Step 5:** Run `uv run pytest -v && uv run ruff check`. Expected: PASS, no lint errors.
- [ ] **Step 6:** Commit `chore: scaffold RoomEncore server with health endpoint`.

### Task 2: Household model and state store

**Files:**
- Create: `server/src/roomencore/model.py`, `server/src/roomencore/state.py`, `server/tests/test_state.py`

**Interfaces:**
- Produces (`model.py`, all `@dataclass(frozen=True)`):
  - `Track(title: str, artist: str | None, album: str | None, art_url: str | None, duration_s: int | None, uri: str | None, service: str | None)`
  - `Room(id: str, name: str, model: str, ip: str, available: bool, volume: int, muted: bool, group_id: str)`. `id` is the Sonos player uid (`RINCON_…`).
  - `Group(id: str, coordinator_id: str, member_ids: tuple[str, ...], name: str, playback: Playback, volume: int, muted: bool, track: Track | None, position_s: int | None, position_at: float | None, queue_position: int | None, queue_version: int, shuffle: bool, repeat: Repeat)`. `id == coordinator_id`. `name` = coordinator room name, plus `" + N"` when N other members exist.
  - `Playback = Literal["playing", "paused", "stopped", "transitioning"]`, `Repeat = Literal["off", "all", "one"]`
  - `HouseholdState(version: int, rooms: dict[str, Room], groups: dict[str, Group])`
  - `QueueItem(position: int, track: Track)`
  - `to_jsonable(obj) -> dict | list` (dataclasses → dicts, tuples → lists)
  - `group_name(coordinator_name: str, member_count: int) -> str`
- Produces (`state.py`):
  - Events: `StateChanged(state: HouseholdState)`, `QueueChanged(group_id: str, queue_version: int)`, `EnqueueFailed(group_id: str, error: str, detail: str)`. `Event = StateChanged | QueueChanged | EnqueueFailed`. `StateStore.enqueue_failed(group_id, error, detail) -> None` emits it (never dropped).
  - `class StateStore`: `snapshot() -> HouseholdState`; `replace(rooms: dict[str, Room], groups: dict[str, Group]) -> None`; `update_room(room: Room) -> None`; `update_group(group: Group) -> None`; `queue_changed(group_id: str) -> None`; `subscribe() -> AsyncIterator[Event]` (async context-managed iterator, one queue per subscriber).
  - Rules: `version` increments only when content actually changes. `queue_changed` increments that group's `queue_version` (which also counts as a state change) and emits `QueueChanged`. A slow subscriber never blocks writers: when its queue holds an unread `StateChanged`, the new one replaces it (latest state wins). `QueueChanged` events are never dropped.

- [ ] **Step 1: Write failing tests** in `test_state.py`:
  - `test_group_name_formats_members`: `group_name("Living Room", 1) == "Living Room"`, `group_name("Living Room", 3) == "Living Room + 2"`.
  - `test_replace_bumps_version_only_on_change`: the same content twice → version unchanged on the second call.
  - `test_update_room_emits_state_changed`.
  - `test_queue_changed_bumps_queue_version_and_emits_event`: `queue_version` 0 → 1, a subscriber receives `QueueChanged("RINCON_A", 1)`.
  - `test_slow_subscriber_gets_latest_state_only`: 10 updates without reading → the subscriber's next `StateChanged` has the latest version, and the queue length is ≤ 1 for StateChanged.
  - `test_to_jsonable_round_trip`: a Group with a Track → plain dict, `member_ids` is a list.
- [ ] **Step 2:** Run `uv run pytest tests/test_state.py -v`. Expected: FAIL.
- [ ] **Step 3:** Implement `model.py` and `state.py`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: household model and state store`.

### Task 3: Backend interface and fake backend

**Files:**
- Create: `server/src/roomencore/errors.py`, `server/src/roomencore/sonos/backend.py`, `server/src/roomencore/sonos/fake.py`, `server/tests/test_fake_backend.py`

**Interfaces:**
- Consumes: `StateStore`, model types (Task 2).
- Produces:
  - `errors.py`: `class RoomEncoreError(Exception)`; `NotFound(RoomEncoreError)`, `InvalidRequest(RoomEncoreError)`, `SpeakerError(RoomEncoreError)`.
  - `backend.py`: `EnqueueMode = Literal["play_now", "next", "end", "replace"]`; `class SonosBackend(Protocol)` with async methods:
    `start(store: StateStore) -> None`, `stop() -> None`,
    `play(group_id: str)`, `pause(group_id: str)`, `next(group_id: str)`, `previous(group_id: str)`, `seek(group_id: str, position_s: int)`,
    `set_group_volume(group_id: str, volume: int)`, `set_room_volume(room_id: str, volume: int)`, `set_room_mute(room_id: str, muted: bool)`,
    `set_play_mode(group_id: str, shuffle: bool | None, repeat: Repeat | None)`,
    `regroup(coordinator_id: str, member_ids: list[str]) -> str` (returns the new group id),
    `ungroup(room_id: str) -> None`,
    `get_queue(group_id: str, offset: int, limit: int) -> tuple[list[QueueItem], int]` (items, total),
    `enqueue(group_id: str, uri: str, metadata: str | None, mode: EnqueueMode) -> None`,
    `queue_remove(group_id: str, position: int)`, `queue_move(group_id: str, from_position: int, to_position: int)`, `queue_clear(group_id: str)`, `queue_play(group_id: str, position: int)`.
    Contract: unknown room/group → `NotFound`; out-of-range positions → `InvalidRequest`; speaker/network failure → `SpeakerError`. After each successful command, the backend updates the store.
  - `fake.py`: `FakeBackend(rooms: list[tuple[str, str]])` (uid, name), all rooms solo and stopped, each with an in-memory queue (`list[Track]`). Test hooks: `fail_next(exc: Exception)` makes the next command raise `exc`; `set_unavailable(room_id: str)`; `external_queue_edit(group_id: str, tracks: list[Track])` simulates a Sonify edit (replaces the queue and calls `store.queue_changed`).

- [ ] **Step 1: Write failing tests** in `test_fake_backend.py`:
  - `test_start_populates_store_with_solo_groups`: 3 rooms → 3 groups, each `id == coordinator_id`.
  - `test_regroup_returns_coordinator_id_and_updates_members`: `regroup("A", ["B"])` → `"A"`; group A members `("A", "B")`, name `"Living Room + 1"`; group B gone.
  - `test_unknown_group_raises_not_found`.
  - `test_enqueue_modes`: `end` appends, `next` inserts after `queue_position`, `replace` clears then adds, `play_now` inserts next and sets playing.
  - `test_queue_move_out_of_range_raises_invalid_request`.
  - `test_fail_next_raises_given_error`.
- [ ] **Step 2:** Run `uv run pytest tests/test_fake_backend.py -v`. Expected: FAIL.
- [ ] **Step 3:** Implement `errors.py`, `backend.py`, `fake.py`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: backend interface and fake backend`.

### Task 4: API token auth

**Files:**
- Create: `server/src/roomencore/auth.py`, `server/tests/test_auth.py`
- Modify: `server/src/roomencore/app.py`

**Interfaces:**
- Consumes: `Settings` (Task 1).
- Produces: `load_or_create_token(settings: Settings) -> str` (`settings.token` if set; otherwise reads `data_dir/token`, or creates it with `secrets.token_urlsafe(32)`, file mode `0o600`, and logs once: `RoomEncore API token created: <token>`). FastAPI dependency `require_token`, applied to every `/api/v1` router except health. `check_ws_token(websocket) -> bool` reads `?token=`.

- [ ] **Step 1: Write failing tests:** `test_token_created_once_and_reused` (tmp dir: same token on the second call, file mode 0600); `test_env_token_overrides_file`; `test_protected_route_401_without_token` (`GET /api/v1/state` → 401, `{"error": "unauthorized"}`); `test_protected_route_ok_with_token`; `test_health_still_public`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement `auth.py` and wire it in `create_app`. Add a placeholder `GET /api/v1/state` returning `{}`; Task 5 replaces it.
- [ ] **Step 4:** Run `uv run pytest -v`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: API token auth`.

### Task 5: REST control endpoints

**Files:**
- Create: `server/src/roomencore/api/rest.py`, `server/tests/test_rest_control.py`
- Modify: `server/src/roomencore/app.py` (lifespan: `await backend.start(store)` / `stop()`; error handlers), `server/tests/conftest.py` (fixture `client` = app with `FakeBackend([("RINCON_A","Living Room"),("RINCON_B","Kitchen"),("RINCON_C","Bathroom")])` and a fixed token)

**Interfaces:**
- Consumes: `SonosBackend`, `StateStore`, `errors` (Tasks 2–4).
- Produces (all under `/api/v1`, all need auth):
  - `GET /state` → `to_jsonable(store.snapshot())`
  - `POST /groups/{group_id}/play|pause|next|previous` → 204
  - `POST /groups/{group_id}/seek` `{"position_s": int ≥ 0}` → 204
  - `POST /groups/{group_id}/volume` `{"volume": int 0–100}` → 204
  - `POST /rooms/{room_id}/volume` `{"volume": int 0–100}` → 204; `POST /rooms/{room_id}/mute` `{"muted": bool}` → 204
  - `POST /groups/{group_id}/play-mode` `{"shuffle"?: bool, "repeat"?: "off"|"all"|"one"}` → 204
  - `PUT /groups` `{"coordinator_id": str, "member_ids": [str]}` → 200 `{"group_id": str}`
  - `POST /rooms/{room_id}/ungroup` → 204
  - Error mapping: `NotFound` → 404, `InvalidRequest` → 400, `SpeakerError` → 502. Body `{"error": "not_found"|"invalid_request"|"speaker_error", "detail": str}`. Pydantic validation stays 422.

- [ ] **Step 1: Write failing tests:**
  - `test_get_state_lists_three_rooms_and_groups`
  - `test_play_sets_group_playing` (then `GET /state` shows `"playing"`)
  - `test_group_volume_validation`: 101 → 422, -1 → 422, 40 → 204
  - `test_regroup_then_old_group_id_404`: `PUT /groups` A+[B] → `{"group_id": "RINCON_A"}`; then `POST /groups/RINCON_B/play` → 404 `not_found` *(Review Focus 2)*
  - `test_speaker_error_maps_to_502_and_server_survives`: `fail_next(SpeakerError("timeout"))` → 502 `speaker_error`; the next request → 204 *(Review Focus 1)*
  - `test_unavailable_room_shown_in_state`: `set_unavailable("RINCON_C")` → `rooms.RINCON_C.available == false` *(Review Focus 1)*
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement `api/rest.py` with Pydantic request models; add error handlers and the lifespan to `app.py`.
- [ ] **Step 4:** Run `uv run pytest -v`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: REST playback, volume and grouping control`.

### Task 6: REST queue endpoints

**Files:**
- Create: `server/src/roomencore/api/queue.py`, `server/tests/test_rest_queue.py`

**Interfaces:**
- Consumes: Task 5 app and error mapping.
- Produces (under `/api/v1/groups/{group_id}/queue`):
  - `GET ?offset=0&limit=100` (limit 1–500) → `{"items": [QueueItem], "total": int, "queue_version": int}`
  - `POST` `{"uri": str, "metadata"?: str, "mode": "play_now"|"next"|"end"|"replace"}` → **202** `{"accepted": true}`. The enqueue runs as a background task, because M0 showed large playlists take >20 s. `uri` may also be a music-service share link (`https://music.apple.com/…`, `https://open.spotify.com/…`); the SoCo backend routes those through ShareLinkPlugin. Success shows up as the usual `queue_changed` push. Failure is pushed on the WebSocket as `{"type": "error", "group_id": str, "error": "speaker_error"|"not_found"|"invalid_request", "detail": str}` (Task 7) and logged.
  - `DELETE /{position}` → 204; `DELETE` (whole queue) → 204
  - `POST /move` `{"from_position": int ≥ 0, "to_position": int ≥ 0}` → 204
  - `POST /{position}/play` → 204

- [ ] **Step 1: Write failing tests:**
  - `test_get_queue_paginates` (25 tracks, offset 20 limit 10 → 5 items, total 25, positions 20–24)
  - `test_enqueue_next_lands_after_current` (POST → 202; after the background task completes, the queue shows the item)
  - `test_enqueue_failure_is_pushed_not_raised`: `fail_next(SpeakerError("timeout"))` → POST still 202, and the store emits an `EnqueueFailed(group_id, error, detail)` event
  - `test_move_reorders`
  - `test_remove_position_out_of_range_400` *(Review Focus 5)*
  - `test_queue_version_in_response_matches_state`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement `api/queue.py` and include the router in `create_app`.
- [ ] **Step 4:** Run `uv run pytest -v`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: REST queue endpoints`.

### Task 7: WebSocket state stream

**Files:**
- Create: `server/src/roomencore/api/ws.py`, `server/tests/test_ws.py`

**Interfaces:**
- Consumes: `StateStore.subscribe()`, `check_ws_token`.
- Produces: `GET /api/v1/ws?token=…` (WebSocket). On connect it sends `{"type": "state", "state": <HouseholdState>}`. It then forwards `StateChanged` as `{"type": "state", …}`, coalesced so at most one is sent per 50 ms, and `QueueChanged` as `{"type": "queue_changed", "group_id": str, "queue_version": int}`, and `EnqueueFailed` as `{"type": "error", "group_id": str, "error": str, "detail": str}`. Client text `{"type": "ping"}` → `{"type": "pong"}`. A bad or missing token closes the socket with code 4401.

- [ ] **Step 1: Write failing tests:**
  - `test_ws_rejects_bad_token` (close code 4401)
  - `test_ws_sends_initial_state`
  - `test_ws_pushes_state_after_command` (POST play → next message has playback `"playing"`)
  - `test_external_queue_edit_pushes_queue_changed`: `fake.external_queue_edit("RINCON_A", [...])` → message `{"type": "queue_changed", "group_id": "RINCON_A", "queue_version": 1}` *(Review Focus 4)*
  - `test_ping_pong`
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement `api/ws.py`.
- [ ] **Step 4:** Run `uv run pytest -v`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: WebSocket state stream`.

### Task 8: SoCo backend (real speakers)

**Files:**
- Create: `server/src/roomencore/sonos/mapping.py`, `server/src/roomencore/sonos/soco_backend.py`, `server/tests/test_mapping.py`, `server/tests/test_soco_backend.py`
- Modify: `server/src/roomencore/__main__.py` (use `SocoBackend` by default; `ROOMENCORE_FAKE=1` → `FakeBackend` with 3 demo rooms)

**Interfaces:**
- Consumes: the `SonosBackend` contract (Task 3), model types (Task 2).
- Produces:
  - `mapping.py` (pure functions): `map_playback(transport_state: str) -> Playback` (`PLAYING`→playing, `PAUSED_PLAYBACK`→paused, `STOPPED`→stopped, `TRANSITIONING`→transitioning, anything else→stopped); `map_play_mode(mode: str) -> tuple[bool, Repeat]` (SoCo modes `NORMAL`, `REPEAT_ALL`, `SHUFFLE`, `SHUFFLE_NOREPEAT`, `REPEAT_ONE`, `SHUFFLE_REPEAT_ONE`); `play_mode_for(shuffle: bool, repeat: Repeat) -> str` (the inverse); `map_track(info: dict, speaker_ip: str) -> Track | None` (SoCo `get_current_track_info()` dict; empty title and uri → None; relative `album_art` → `http://{ip}:1400{path}`; `duration` "H:MM:SS" → seconds); `parse_hms(value: str) -> int | None`.
  - `SocoBackend(settings: Settings)` implementing `SonosBackend`. Blocking SoCo calls go through `asyncio.to_thread`. It sets `soco.config.EVENTS_MODULE = soco.events_asyncio` before subscribing. Discovery runs at start and every 60 s. It subscribes to `avTransport`, `renderingControl`, `zoneGroupTopology` and `contentDirectory` (queue) per speaker with auto-renew; queue/container-update events → `store.queue_changed`. If subscribing to a speaker fails, or its subscription is dropped, the backend polls that speaker every `settings.poll_interval_s` seconds and retries the subscription each cycle. Speaker exceptions → `SpeakerError`, and the room is marked `available=False` until the next successful contact. Enqueue calls use a SoCo request timeout of 120 s (M0: a 2,166-track playlist took >20 s). Share links go through `soco.plugins.sharelink.ShareLinkPlugin`; container items use `add_to_queue`, never `play_uri` (M0: UPnP 714). SoCo queue indexes are converted to the API's 0-based positions; verify each SoCo call's indexing against SoCo docs and note it in a code comment.

- [ ] **Step 1: Write failing tests** in `test_mapping.py`: `test_map_playback_known_and_unknown`; `test_play_mode_round_trip` (every SoCo mode → (shuffle, repeat) → same mode); `test_map_track_absolute_art_url` (`/getaa?...` + ip `10.0.0.5` → `http://10.0.0.5:1400/getaa?...`); `test_map_track_empty_returns_none`; `test_parse_hms` (`"0:03:25"` → 205, `""` → None, `"NOT_IMPLEMENTED"` → None).
- [ ] **Step 2: Write failing tests** in `test_soco_backend.py`, using a patched subscribe that raises: `test_subscription_failure_falls_back_to_polling`. With `poll_interval_s=0.05` and a mocked speaker whose volume changes 20 → 35, the store shows volume 35 within 0.5 s *(Review Focus 3)*. Also `test_speaker_exception_maps_to_speaker_error_and_unavailable`.
- [ ] **Step 3:** Run `uv run pytest tests/test_mapping.py tests/test_soco_backend.py -v`. Expected: FAIL.
- [ ] **Step 4:** Implement `mapping.py` and `soco_backend.py`.
- [ ] **Step 5:** Run `uv run pytest -v`. Expected: PASS.
- [ ] **Step 6: Manual check on real speakers** (on the user's Mac, same LAN): `cd server && ROOMENCORE_DATA_DIR=./.data uv run python -m roomencore`. Then with curl and the logged token: `GET /api/v1/state` lists Living Room, Kitchen and Bathroom; `PUT /groups` groups Living Room + Kitchen and Sonify shows the group within ~1 s; changing volume in Sonify updates `GET /state` within ~1 s; the queue added in Sonify appears via `GET …/queue`. Record the results in the PR description.
- [ ] **Step 7:** Commit `feat: SoCo backend with events and polling fallback`.

### Task 9: Docker image, CI and Home Assistant add-on wrapper

**Files:**
- Create: `docker/Dockerfile`, `docker/compose.example.yml`, `.github/workflows/ci.yml`, `repository.yaml`, `addon/roomencore/config.yaml`, `addon/roomencore/DOCS.md`
- Modify: `README.md` (install: Docker compose and HA add-on)

**Interfaces:**
- Consumes: `python -m roomencore` (Task 1), env settings.
- Produces: image `ghcr.io/<github-owner>/roomencore:<version>` for `linux/amd64` and `linux/arm64`, with `EXPOSE 8584` and `VOLUME /data`. Compose uses `network_mode: host`. The add-on store repo (`repository.yaml` at the repo root, next to the future HACS files) holds the add-on `addon/roomencore/config.yaml`: `slug: roomencore`, `image` = the GHCR image, `host_network: true`, `arch: [amd64, aarch64]`, `ports: {8584/tcp: 8584}`, and the add-on's `/data` used as the data dir. Ask the user for `<github-owner>` before writing these files.

- [ ] **Step 1:** Dockerfile: `python:3.12-slim` base, uv install of `server/` (no dev deps), non-root user, `CMD ["python", "-m", "roomencore"]`.
- [ ] **Step 2:** Verify the local build: `docker build -f docker/Dockerfile -t roomencore:dev .` Expected: success. Then `docker run --rm -e ROOMENCORE_FAKE=1 -p 8584:8584 roomencore:dev`, and `curl localhost:8584/api/v1/health` returns `{"status":"ok","version":"0.1.0"}`.
- [ ] **Step 3:** CI: on push/PR, `ruff check` + `pytest` in `server/`. On tag `v*`, buildx multi-arch and push to GHCR.
- [ ] **Step 4:** Add-on files and `DOCS.md`: where to find the token (the add-on log), port 8584, the host-network note.
- [ ] **Step 5:** Commit `build: Docker image, CI and HA add-on wrapper`.
- [ ] **Step 6: Manual check (with the user):** push to GitHub, tag `v0.1.0`, add the repo URL in HA's add-on store, install and start the add-on, then `GET http://<ha-host>:8584/api/v1/state` lists the three Sonos rooms.
