# Spotify relay sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One-tap Spotify developer-app sign-in through a static relay page, paste-back kept as fallback, Sonos link kept as a clearly labelled reduced option.

**Architecture:** The server builds the authorize URL with the relay address as `redirect_uri` and the web app's origin inside `state`. The static relay page forwards the browser to `<origin>/spotify-callback`; the web app posts the address to a public `finish` route authorised by `state`. Everything else (token exchange, storage, the slot) is unchanged.

**Tech Stack:** Python/FastAPI/aiohttp (server, pytest), Lit/TypeScript (web, vitest), plain HTML/JS (relay page).

**Spec:** `docs/superpowers/specs/2026-12-15-spotify-relay-signin-design.md`

## Global Constraints
- API under `/api/v1`; bearer token on everything except `/health` and the one new `POST /api/v1/music/spotify/finish`.
- Relay address constant: `RELAY_URI = "https://erlendlarsen.github.io/RoomEncore/spotify-callback/"`; paste address stays `http://127.0.0.1:8585/callback`. Relay mode ships **off** (`RELAY_ENABLED = false` in the web app) until GitHub Pages is live; flipping it is the only step left.
- Pending sign-in: in memory, single use, expires after 10 minutes (600 s).
- Tests use `FakeBackend`, never real speakers or Spotify. TDD. Files small and single-purpose.
- Docs in the same change: `docs/guides/accounts.md`, `docs/api.md`, `docs/backlog.md`; regenerate the API spec (`uv run python -m roomencore.openapi_export`). No new numbered decisions. Keep .md short.
- No tokens, codes or verifiers in logs or error text.

## Review Focus
- Wrong, reused or expired `state` on `finish`: refused, and a wrong state leaves the real pending attempt intact.
- `finish` with no pending attempt: refused with a plain message.
- `origin` in `state` is not trusted by the server for anything; only the relay page reads it.
- Relay page given a missing, malformed or public-host-over-http origin: shows an error, no redirect.
- Paste-mode attempt still completes after the change (redirect address read from the attempt).

---

### Task 1: PKCE helpers take the redirect address
**Files:** Modify `server/src/roomencore/music/providers/spotify_web/pkce.py`; Test `server/tests/test_music_spotify_pkce.py` (create).

**Interfaces:**
- Produces: `RELAY_URI`, `REDIRECT_URI` (existing); `begin(client_id: str, redirect_uri: str = REDIRECT_URI, origin: str | None = None) -> tuple[str, str, str]` (url, verifier, state); with `origin` the state is `"<random>.<base64url(origin)>"`; `exchange(session, client_id, code, verifier, token_url=TOKEN_URL, redirect_uri=REDIRECT_URI)`.

- [ ] Write failing tests: `begin` with `RELAY_URI` puts that `redirect_uri` in the URL query; with `origin="http://ha.local:8585"` the state's second part base64url-decodes to that origin; without `origin` the state has no `.`; `exchange` posts the given `redirect_uri` in the form (use an aiohttp test server or the existing fixture style in `test_music_spotify_provider.py`).
- [ ] Run `uv run pytest server/tests/test_music_spotify_pkce.py -q`; expect FAIL.
- [ ] Implement the signatures above; defaults keep existing callers working.
- [ ] Run the new tests and `test_music_spotify_provider.py`; expect PASS. Commit.

### Task 2: Provider keeps the attempt, offers `finish`
**Files:** Modify `spotify_web/provider.py`, `music/wiring.py`, `music/connect.py`; Test `server/tests/test_music_spotify_provider.py`.

**Interfaces:**
- Consumes: Task 1.
- Produces: `SpotifyWebProvider.connect(body)` accepts optional `mode` (`"relay"` or `"paste"`, default `"paste"`) and, for relay, `origin` (required, must start with `http://` or `https://`, else `InvalidRequest`); `_pending` becomes a small dataclass `Pending(client_id, verifier, state, redirect_uri, expires_at)` with a `now: Callable[[], float]` injected into the provider for tests; `async finish(redirect_url: str) -> dict` (public path: no pending, expired or state mismatch → `InvalidRequest`; mismatch does not clear pending; success clears it, stores tokens like `complete`, returns `{"step": "done"}`); `complete` uses the attempt's `redirect_uri`. `SpotifySlot.finish` delegates to `web.finish`; `ProviderFactory.finish(pid, body)` calls the slot and emits the `music_accounts_changed` event on done.

- [ ] Failing tests: relay connect returns a URL whose `redirect_uri` is `RELAY_URI` and whose state carries the origin; paste connect unchanged; `complete` in relay mode sends `RELAY_URI` to the token call; `finish` succeeds once then fails on reuse; wrong state fails and a later right state still succeeds; `finish` after 601 s fails; relay without `origin` or with `ftp://x` is `InvalidRequest`; a second `connect` replaces the first attempt.
- [ ] Run; expect FAIL. Implement. Run `test_music_spotify_provider.py` and `test_music_connect.py`; expect PASS. Commit.

### Task 3: Public `finish` route
**Files:** Modify `server/src/roomencore/api/music_v2.py` (or a new `api/spotify_public.py` included in the `public` router in `app.py`; prefer the new file); Test `server/tests/test_music_spotify_finish_api.py` (create).

**Interfaces:** `POST /api/v1/music/spotify/finish`, body `{"redirect_url": str}`, no bearer token. Returns `{"step": "done"}` or the standard error body (`400 invalid_request`). Body read raw like `_body` so a bad paste never echoes in a validation error.

- [ ] Failing tests: no auth header + valid pending → 200 and provider connected; wrong state → 400 and no token stored; no pending → 400; other routes under `/music` still 401 without a token.
- [ ] Run; expect FAIL. Implement and include in `public`. Run; expect PASS.
- [ ] `uv run python -m roomencore.openapi_export`, then `uv run pytest -q` and `uv run ruff check`; expect green. Commit.

### Task 4: Relay page
**Files:** Create `site/spotify-callback/index.html`, `site/spotify-callback/relay.js`; Test `web/test/relay.test.ts`.

**Interfaces:** `relay.js` exports `targetFor(search: string): { ok: true; url: string } | { ok: false; reason: string }`. It reads `code`, `state` (and `error`) from the query, decodes the origin from `state.split(".")[1]` (base64url), accepts it only if it is `http:`/`https:` and (host is `localhost`, an IPv4 in 10/8, 172.16/12, 192.168/16 or 169.254/16, ends `.local` or `.home.arpa`, has no dot, or the scheme is `https:`), and returns `<origin>/spotify-callback?code=…&state=…` (URL-encoded). `index.html` loads it, shows "Continuing to <origin>…" with a Cancel link, redirects after 1500 ms, shows the reason otherwise. No storage, no network calls, no logging.

- [ ] Failing tests for: private IP and `.local` accepted; `http://example.com` refused; `https://x.ui.nabu.casa` accepted; missing state, bad base64, `javascript:` origin and Spotify `error=access_denied` refused with a reason; code and state are encoded in the output.
- [ ] Run `npm test -- relay` in `web/`; expect FAIL. Implement. Expect PASS. Commit.

### Task 5: Web callback route
**Files:** Modify `web/src/app-root.ts`, `packages/client/src` (new `spotifyFinish`); Create `web/src/views/spotify-callback.ts`; Test `web/test/spotify-callback.test.ts`.

**Interfaces:** `spotifyFinish(baseUrl: string, redirectUrl: string): Promise<void>` (no token header; throws on non-200). `<re-spotify-callback>` renders "Linking Spotify…", calls it with `location.href`, then replaces the URL with `/` and shows a success or error line (error text: "That sign-in didn't work. Start again from Music accounts."). `app-root` shows it, before any token handling, when `location.pathname.endsWith("/spotify-callback")`, like the existing `/party` guest branch.

- [ ] Failing tests: success path calls the client once with the full address; failure shows the error text; no token header sent.
- [ ] Implement, run web tests, `npm run build` type-check; expect green. Commit.

### Task 6: Accounts sheet: wizard, both options, labelled features
**Files:** Modify `web/src/views/accounts-view.ts`; Create `web/src/spotify-setup.ts` (`RELAY_URI`, `PASTE_URI`, `RELAY_ENABLED = false`); Test `web/test/accounts.test.ts`.

**Interfaces:** Spotify block shows two options at once: **Link via Sonos** and **Use your own developer app**, each with a short feature line:
- Own app: "Open playlists and edit them, liked songs, save from the player, recently played – plus everything the Sonos link gives."
- Sonos link only: "Search, and playlists, albums and liked songs that play whole. No playlist editing, no opening Spotify playlists to their tracks, no saving, no recent plays."
The dev-app option opens a 3-step guide (create the app at developer.spotify.com/dashboard; copy the redirect address(es) with a copy button, relay first when `RELAY_ENABLED`; paste the Client ID) then **Continue**. `spotifyDev` sends `{client_id, mode, origin: location.origin}`; `mode` is `"relay"` only when `RELAY_ENABLED` and `location.pathname` is `/`. With relay on, a "Trouble signing in? Use paste instead" link sends `mode: "paste"`. Remove the "disconnect first" hint and the Client ID gate: the dev-app option shows whenever Spotify is not connected through the web API (status of a Sonos-only link still lets you add the dev app; the connect call keeps the Sonos link).
- [ ] Failing tests: both options and both feature lines render; with `RELAY_ENABLED` false the request has `mode: "paste"`; with it true (mock the constant) `mode: "relay"` and `origin`; the copy button copies the right address; the old hint text is gone.
- [ ] Implement; run web tests and type-check; expect green. Commit.

### Task 7: Docs
**Files:** Modify `docs/guides/accounts.md`, `docs/api.md`, `docs/backlog.md`.

- [ ] Accounts guide: rewrite the Spotify section around the two options with the same feature lines as Task 6, the developer-app steps, the relay sign-in (and that relay is not offered behind a path prefix), the paste fallback, a troubleshooting line for "relay page doesn't open". API doc: `connect` gains `mode` and `origin`; new `POST /music/spotify/finish` (no token, shapes, errors, example). Backlog: remove the redirect item.
- [ ] `uv run pytest -q` (includes the stale-spec test) and web tests; expect green. Commit.

### Task 8 (manual, owner)
- [ ] After GitHub Pages is live and the repo is safe to make public: publish `site/`, set `RELAY_ENABLED = true`, check the relay address matches `RELAY_URI` in both `pkce.py` and `spotify-setup.ts`, do one real sign-in from a phone. Not done by the agent.
