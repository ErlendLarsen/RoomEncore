# Guided HTTPS Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show in the web app whether HTTPS works and how to fix it, and document first-time setup.

**Architecture:** A server module loads and inspects the certificate once; `tls_files` and the running server use its answer. A token-protected endpoint reports status; a web sheet turns it into warnings and tests the address from the device.

**Tech Stack:** Python stdlib `ssl`, FastAPI, Lit, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-guided-https-design.md`

## Global Constraints

- RoomEncore never issues or renews certificates and never stores DNS provider tokens.
- A bad certificate never stops the server; an encrypted key never prompts.
- No new dependencies. Tests use `make_cert` (`server/tests/certs.py`) and `FakeBackend`.
- Public repo: examples are `roomencore.example.com`, `192.168.1.x`.
- Server: `uv run pytest -q`, `uv run ruff check` in `server/`. Web: `npm test`, `npm run typecheck` at the root.

## Review Focus

- A key or certificate the process may not read: HTTP only with a problem, no crash.
- A renewal caught half-written (new cert, old key): old certificate keeps serving, next check recovers.
- DNS lookup slow or failing: the status answers within a few seconds with empty `addresses`.
- An older server without the endpoint: the row shows no value and the app works.
- A saved public address with a trailing port: coverage compares the hostname only.

---

### Task 1: Load the certificate safely and reload it on renewal

**Files:** Create `server/src/roomencore/certificate.py`, `server/tests/test_certificate.py`. Modify `config.py` (`tls_files`), `serve.py`, `__main__.py`, `app.py`, `tests/test_serve.py`, `tests/test_supervisor.py` (use real certs).

**Interfaces (produces):**
- `CertInfo(names: tuple[str, ...], expires: float)`; `read_cert(path: Path) -> CertInfo | None`
- `pair_problem(cert: Path | None, key: Path | None) -> str | None`: `cert_missing`, `key_missing`, `cert_unreadable`, `key_mismatch`, `key_encrypted`; None when both load or neither is set
- `class Tls(settings)`: `configured: bool`, `serving: bool`, `problem: str | None`, `info: CertInfo | None`, `reload_if_changed(context: ssl.SSLContext) -> None`
- `app.state.tls`; `DualServer(config, first_byte_timeout_s=10.0, tls: Tls | None = None, reload_interval_s=60.0)`
- `tls_files(settings)` keeps its signature and returns None when `pair_problem` is not None.

- [ ] Write failing tests: each problem code (mismatch = keys from two `make_cert` dirs; encrypted = `openssl pkey -aes256 -passout pass:x`; a garbage key with a good cert = `key_mismatch`; only one setting set = the other's `_missing`); expired or not, `read_cert` returns names and expiry; after replacing both files, a new TLS connection to a running `DualServer` gets the new certificate; replacing only the cert keeps the old one and sets `problem`, and `serving` stays True.
- [ ] Run `uv run pytest tests/test_certificate.py tests/test_serve.py -q`; expect failures.
- [ ] Implement. Load with `load_cert_chain(cert, key, password=...)` where the password callback raises. Reload validates on a fresh context before touching the live one. `__main__` logs `HTTPS off: <problem>` (keep "certificate not found" for missing files).
- [ ] Full server tests and ruff pass. Commit `feat: survive a bad certificate and reload a renewed one`.

### Task 2: `GET /api/v1/settings/https`

**Files:** Create `server/src/roomencore/https_status.py`, `server/tests/test_https_status.py`. Modify `api/settings.py`, `docs/api.md`, `docs/api/openapi.json` (regenerate).

**Interfaces:** consumes `Tls`, `lan_ip`, `https_url`. Produces:
`https_status(tls: Tls, public_url: str | None, port: int | None, resolve=..., lan=lan_ip) -> dict` with `state` (`off|external|error|on`), `problem`, `names: list[str]`, `expires` (ISO 8601 UTC or null), `address`, `public_url_covered: bool | null`, `dns: {name, addresses, points_here: bool | null} | null`.

Rules: `external` = not configured and `public_url` is https (address = it, `dns` null). `address` = `public_url` if https and covered, else `https://<first non-wildcard name>[:port]`, else null. A wildcard covers exactly one label. `public_url_covered` is null without an https public URL or certificate names. `points_here` is null when `lan()` is None.

- [ ] Write failing tests, one per state, plus: wildcard-only cert gives `address` null; `*.example.com` covers `a.example.com` not `a.b.example.com`; failing and slow `resolve` give `addresses: []`; endpoint is 401 without token.
- [ ] Run; expect failures. Implement; the route resolves off the event loop with a 3 s limit.
- [ ] Document the endpoint in `docs/api.md` (field table, example, `401`), run `uv run python -m roomencore.openapi_export`.
- [ ] Full tests and ruff pass. Commit `feat: HTTPS status endpoint`.

### Task 3: HTTPS row and sheet

**Files:** Create `web/src/https-status.ts`, `web/src/views/https-sheet.ts`, `web/test/https-sheet.test.ts`. Modify `packages/client/src/{api,types}.ts`, `web/src/destinations.ts` (`SheetName` adds `"https"`), `views/system-view.ts`, `app-root.ts`, `test/system.test.ts`, rebuilt `custom_components/roomencore/www/roomencore-panel.js`.

**Interfaces:** `ApiClient.httpsStatus(): Promise<HttpsStatus>` (fields as Task 2). `warnings(s, now: number): {key, text}[]`, `summary(s, now): "Off"|"Problem"|"On"`. `re-system` gets `httpsApi: Pick<ApiClient,"httpsStatus"> | null = null` (null hides the row; app-root passes null when embedded). `re-https`: `open`, `api`, `probe: (url: string) => Promise<unknown>` defaulting to `fetch(url, {mode: "no-cors"})`; fires `close`.

Warning keys: `problem`, `expired`, `expires_soon` (21 days), `not_covered`, `no_address`, `no_resolve`, `elsewhere`. `summary` is Problem for `error` or any warning but `expires_soon`; `external` is On. Each `text` says what is wrong and the fix in one sentence.

- [ ] Write failing tests: each key and `summary`; row absent without `httpsApi`; row value absent when the call rejects; "Test from this device" probes `<address>/api/v1/health` and shows success or "This device can't open the address" with the causes (untrusted certificate, router DNS blocking, name not known); off state lists name, certificate, settings and links to `https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md`.
- [ ] Run `npm test`; expect failures. Implement, following `pair-phone-sheet.ts`.
- [ ] `npm test`, `npm run typecheck`, `npm run build` pass. Check the sheet in a browser at 390×844 against the fake server. Commit `feat: HTTPS page under System`.

### Task 4: Country in Settings, plain-language certificate fields

**Files:** Create `addon/roomencore/translations/en.yaml`, `web/src/countries.ts`. Modify `addon/roomencore/config.yaml` (drop `country`), `server/src/roomencore/config.py` (stop reading the option; keep the env var), `music/apple.py`, `__main__.py`, `web/src/views/settings-panel.ts`, `custom_components/roomencore/www/roomencore-panel.js` (rebuilt), `docs/api.md`, `tests/{test_logs,test_config,test_music_apple}.py`, `web/test/settings-panel.test.ts`.

**Interfaces:** `AppleCatalog(country: str | Callable[[], str], ...)`; `__main__` passes the same callable it gives `real_build`. `COUNTRIES: readonly string[]` (the two-letter codes Apple Music sells in); names come from `Intl.DisplayNames(["en"], {type: "region"})`, sorted by name. The panel uses the existing `ApiClient.setCountry(code | null)`.

- [ ] Failing tests: after the setting changes, the next catalogue search sends the new `country` and does not return results cached for the old one; the `country` add-on option is ignored; every `schema` key has `configuration.<key>.name` and `.description`; the dropdown shows "Automatic" for null, "Norway" for `no`, saves null for Automatic, and keeps a saved code missing from the list as an entry.
- [ ] Run server and web tests; expect failures. Implement.
- [ ] Translations: "Certificate file" / "Key file": file name only (`fullchain.pem` / `privkey.pem`), not a path; in Home Assistant's `ssl` folder; leave both empty for plain http.
- [ ] All tests, ruff, typecheck and build pass. Commit `feat: pick the country in Settings`.

### Task 5: Guides

**Files:** Create `docs/guides/https.md`. Modify `docs/guides/install.md`, `addon/roomencore/DOCS.md`, `docs/guides/accounts.md`, `docs/README.md`, `docs/backlog.md`, `docs/roadmap.md`.

- [ ] Read the current Let's Encrypt app documentation (`github.com/home-assistant/addons`, `letsencrypt/DOCS.md`) and certbot's Docker and DNS plugin docs; take option names and commands from them.
- [ ] Write `https.md` with the sections the spec's Docs list names; troubleshooting is one entry per warning and problem code, using the sheet's wording. Include a YAML automation that starts the Let's Encrypt app on a schedule (`hassio.addon_start`, slug `core_letsencrypt`, checked against current HA docs) and a runnable compose example for Docker. Say that the Home Assistant `ssl` folder is where both apps share the files.
- [ ] Replace the `country` option in `install.md`, `accounts.md` and `DOCS.md` with the Settings dropdown.
- [ ] Add the first-time checklist to `install.md`; link the guide from the others; close the backlog item and add the roadmap row.
- [ ] `uv run pytest -q` passes (doc tests). Commit `docs: HTTPS and first-time setup guide`.
