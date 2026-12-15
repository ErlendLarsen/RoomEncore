# HTTP and HTTPS on One Port Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With a certificate set, port 8584 answers HTTP and HTTPS, and the app over HTTP links to the HTTPS address.

**Architecture:** A `uvicorn.Server` subclass owns the listening socket, peeks each connection's first byte and hands the socket to uvicorn's HTTP protocol with or without TLS. `/health` reports the HTTPS address; the web app shows it as one dismissible line.

**Tech Stack:** Python 3.12, uvicorn, FastAPI, pytest; Lit, TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-https-and-http-design.md`

## Global Constraints
- No certificate: behaviour is unchanged (`uvicorn.run`).
- No new dependencies. No redirect, no second port, no guided setup.
- **An uvicorn upgrade can break the one-port server** (it uses `Config.http_protocol_class`, `Server.server_state`, lifespan state). The module says so in its docstring, and Task 1's test must exercise the real server.
- Tests generate their certificate at run time with the `openssl` CLI. Never commit a key.
- Copy, verbatim: `Install the app: open the https address`, `Couldn't reach RoomEncore.`
- Public repo: generic examples only. Docs change in the same task as the behaviour.
- Server commands run in `server/`; web commands in `web/`.

## Review Focus
- A connection that sends nothing, or closes at once: others are still served, shutdown does not hang (Task 1).
- Port already taken: the server fails to start with an error, not a silent half-start (Task 1).
- Certificate with only wildcard names or none, or unreadable: no link, `/health` still answers (Task 2).
- Host header without a port: the link has no `:None` (Task 2).
- `/health` fails or the browser refuses storage: the app works, without the link or without remembering (Task 3).

---

### Task 1: One-port server

**Files:** Create `server/src/roomencore/serve.py`, `server/tests/test_serve.py`, `server/tests/certs.py`. Modify `server/src/roomencore/__main__.py`, `docs/guides/install.md`, `addon/roomencore/DOCS.md`, `docs/integration.md`, `docs/api.md` (the "speaks HTTPS on the same port" line).

**Interfaces:**
- Produces: `class DualServer(uvicorn.Server)` with `__init__(self, config: uvicorn.Config, first_byte_timeout_s: float = 10.0)`. Also `tests/certs.py`: `make_cert(dir: Path, san: str | None = "DNS:music.example.com") -> tuple[Path, Path]` (cert, key).

- [ ] **Step 1: Write the failing tests** in `test_serve.py`. A fixture starts `DualServer` as a task on a free port over a tiny FastAPI app (lifespan recording start/stop, one GET route, one WebSocket route sending `websocket.url.scheme`), waits for `server.started`, and stops it with `server.should_exit = True`.
  - `test_serves_http_https_ws_wss`: all four answer; the WebSocket text is `ws` / `wss`; the GET route sees `request.client.host == "127.0.0.1"`.
  - `test_idle_and_closed_connections_do_not_block`: with one socket left silent and one opened and closed, GETs still answer; with `first_byte_timeout_s=0.2` the silent socket reads `b""` within 2 s.
  - `test_shutdown_is_clean`: with a silent socket open, the task ends within 5 s and the lifespan recorded `["start", "stop"]`.
  - `test_port_in_use_raises`: the port is already bound, so `serve()` raises `OSError` and lifespan startup never ran.
- [ ] **Step 2:** `uv run pytest tests/test_serve.py -q`. Expected: FAIL, no module `roomencore.serve`.
- [ ] **Step 3: Implement.** This shape was run once in a throwaway script; keep it:

```python
async def startup(self, sockets=None):
    # bind first: socket.create_server((config.host, config.port), backlog=config.backlog), non-blocking
    # await self.lifespan.startup(); if self.lifespan.should_exit: close, set should_exit, return
    # start the accept loop task; self.servers = []; self.started = True; log the address

async def _handle(self, sock):
    # wait until readable (loop.add_reader on sock.fileno(), with timeout; always remove_reader)
    # first = sock.recv(1, socket.MSG_PEEK); close if empty, on OSError or on timeout
    await loop.connect_accepted_socket(
        lambda: self.config.http_protocol_class(
            config=self.config, server_state=self.server_state, app_state=self.lifespan.state),
        sock, ssl=self.config.ssl if first == b"\x16" else None)

async def shutdown(self, sockets=None):
    # cancel the accept task, close the listener, cancel pending _handle tasks
    await super().shutdown(sockets)
```

  Keep a set of handler tasks. A failed TLS handshake closes that socket only. The config must be loaded before `config.ssl` is read (`serve()` does this).
- [ ] **Step 4:** In `main()`: with `tls`, `DualServer(uvicorn.Config(...same arguments...)).run()`; without, keep `uvicorn.run`.
- [ ] **Step 5:** `uv run pytest -q && uv run ruff check`. Expected: PASS.
- [ ] **Step 6:** Update the docs listed above: both protocols on 8584, no more "HTTPS only". The add-on still announces HTTPS to the integration.
- [ ] **Step 7:** Commit `feat: answer HTTP and HTTPS on one port`.

### Task 2: HTTPS address in /health

**Files:** Create `server/src/roomencore/https_url.py`, `server/tests/test_https_url.py`. Modify `server/src/roomencore/app.py` (`health`), `docs/api.md`.

**Interfaces:**
- Consumes: `tls_files(settings)`, `SettingsStore.public_url()`, `tests/certs.make_cert`.
- Produces: `cert_name(certfile: Path) -> str | None` and `https_url(public_url: str | None, certfile: Path | None, port: int | None) -> str | None`. `GET /health` returns `{"status", "version", "https_url": str | null}`.

- [ ] **Step 1: Failing tests.**
  - `cert_name`: `DNS:*.example.com,DNS:music.example.com` gives `music.example.com`; only wildcard, no SAN, and a garbage file give `None`.
  - `https_url`: `certfile=None` gives `None` even with an https public address; `("https://a.example.com", cert, 8584)` gives it unchanged; an `http://` public address falls back to `https://music.example.com:8584`; `port=None` gives `https://music.example.com`.
  - `/health` without a certificate has `"https_url": None`; with one, requested with `Host: 192.168.1.5:8584`, has `https://music.example.com:8584`.
- [ ] **Step 2:** `uv run pytest tests/test_https_url.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read names with `ssl._ssl._test_decode_cert(str(path)).get("subjectAltName", ())`, returning `None` on any exception (private but stdlib; comment this). `health` passes `request.url.port` and uses `tls_files(settings)`.
- [ ] **Step 4:** Update the existing assertion in `tests/test_health.py` and the `/health` section of `docs/api.md` (field table, example, null cases).
- [ ] **Step 5:** `uv run pytest -q && uv run ruff check`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: report the https address in /health`.

### Task 3: Link to the https address

**Files:** Create `web/src/views/https-link.ts`, `web/test/https-link.test.ts`. Modify `web/src/views/home-view.ts`, `web/src/app-root.ts`, `packages/client/src/api.ts`, `docs/guides/web-app.md`.

**Interfaces:**
- Consumes: `/health`'s `https_url`.
- Produces: `health()` typed with `https_url?: string | null`; element `re-https-link` with properties `url: string | null` and `protocol: string` (default `location.protocol`); `HomeView.httpsUrl: string | null` (default `null`, so the HA card shows nothing).

- [ ] **Step 1: Failing tests** (pattern: `test/install-hint.test.ts`):
  - with `url` and `protocol="http:"`, one link with `href` = url and the exact copy;
  - nothing for `protocol="https:"` or `url=null`;
  - the `Dismiss` button hides it, and it stays hidden on remount (key `roomencore.httpsLinkDismissed`);
  - with `localStorage` throwing, Dismiss still hides it.
- [ ] **Step 2:** `npx vitest run test/https-link.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the element; render it first in `re-home`. In `app-root.ts`, after the `ApiClient` is created, set a state field from `api.health()`, ignoring errors, and pass `.httpsUrl` to `re-home`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Add two sentences to `docs/guides/web-app.md`; commit `feat: link to the https address from Home`.

### Task 4: Real reason when saving the address fails

**Files:** Create `web/src/error-text.ts`. Modify `web/src/views/settings-panel.ts` (`saveAddress`), `web/src/views/party-sheet.ts` (`run`), `web/test/settings-panel.test.ts`, `web/test/party-sheet.test.ts`, `docs/backlog.md`.

**Interfaces:**
- Produces: `errorText(e: unknown, fallback: string): string`. An `ApiError` with a server detail gives the detail; an `ApiError` without one (message equals `${status} ${code}`) gives `fallback`; anything else gives `Couldn't reach RoomEncore.`

- [ ] **Step 1: Failing tests.** Replace "says so when saving fails" with: a rejected `new ApiError(422, "invalid_request", "url must not have a path, query or fragment")` shows that text; a rejected `new TypeError("Failed to fetch")` shows `Couldn't reach RoomEncore.` Add the second case for the party sheet's Save.
- [ ] **Step 2:** `npx vitest run test/settings-panel.test.ts test/party-sheet.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Fallbacks stay: Settings "Couldn't save the address. Use http:// or https:// with no path.", party sheet "Something went wrong. Try again."
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** In `docs/backlog.md`, leave under "HTTPS setup" only the guided-setup item. Commit `fix: show why saving the address failed`.
