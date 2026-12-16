# Guided HTTPS setup

## Why
A first public install showed that getting HTTPS working is the hard part, and the web app can only be installed over HTTPS. Mistakes only show up in the log, if at all.

## Goals
- A page in the web app says whether HTTPS works, and if not, what to fix.
- A bad certificate never stops the server: it serves HTTP and says why.
- A guide takes a new user from nothing to an installed app, as a Home Assistant app or in Docker.

Non-goals: RoomEncore getting or renewing certificates, storing DNS provider tokens, editing `certfile`/`keyfile` from the web app, a second port, forcing HTTPS, the page inside the Home Assistant panel or cards.
Anti-goal: a green status while phones cannot open the address.

## Approaches
1. **Check and explain (chosen).** The server inspects the files and the name; the user gets the certificate with their own tools.
2. RoomEncore gets the certificate itself: easiest for Docker, but much more to build and maintain, and it holds a token that can change DNS.
3. Docs only: quickest, but mistakes stay hidden.

## Design

### Server
- `GET /api/v1/settings/https` (token required) returns the status:
  - `state`: `off` (no files configured), `external` (no files, but the saved public address is https: something else, such as a reverse proxy, handles it), `error` (configured, serving HTTP only), `on`.
  - `problem` (with `error`): `cert_missing`, `key_missing`, `cert_unreadable`, `key_mismatch`, `key_encrypted`.
  - `names` (DNS names in the certificate), `expires` (ISO time or null).
  - `address`: the https address to use. The saved public address if it is https and the certificate covers it, else as `https_url` today.
  - `dns`: `{name, addresses, points_here}` for that address as the server resolves it; null without a name. `points_here` compares with the server's LAN address.
  - Warnings, derived by the client from these fields: expired, expires within 21 days, saved address not covered, name does not resolve, name points elsewhere. Also `public_url_covered` (bool or null) for the third, and "set your public address" when there is no usable address (a wildcard-only certificate). With `external`, `address` is the saved one, there is no certificate or DNS check, and the sheet offers the device test.
- `port_mismatch` (bool): HTTPS is on, the address is the saved public one and points here, but its port is not the server's; the client warns (a local reverse proxy may forward it).
- Loading: a certificate that cannot be loaded means HTTP only and one log line with the reason. An expired one is still served. An encrypted key never prompts for a password.
- Renewal: when the files change on disk, the server loads them for new connections without a restart. A failed reload keeps the old certificate and is reported in `problem` with `state: on`.

### Web app
- System gets an **HTTPS** row (hidden when embedded in Home Assistant) with a value: Off, Problem, On. Problem covers `error` and every warning except "expires soon" and "name does not resolve" (routers that filter private addresses make a working setup look unresolved to the server); `external` shows On.
- The sheet shows the status, each warning with one sentence on the fix, the address as a link, and **Test from this device**: the browser requests the address's `/api/v1/health` (`no-cors`), so it also catches an untrusted certificate, router DNS blocking and a phone that cannot resolve the name.
- When off, it lists the three things needed (a name, a certificate, the two settings) and links to the guide.

### Home Assistant Configuration tab
- `addon/roomencore/translations/en.yaml` gives every option a readable name and help text in everyday words:
  - Certificate file and key file: the file name only (`fullchain.pem`, `privkey.pem`), not a path like `/ssl/fullchain.pem`; the file must be in Home Assistant's `ssl` folder, where the Let's Encrypt app puts it; leave both empty for plain http.

### Country moves into RoomEncore
- Settings gets a **Country** dropdown with country names, plus **Automatic** (the default). It saves through the existing `PUT /settings/country` and works the same in Docker and Home Assistant.
- It applies at once to Apple Music when signed out (albums, artist pages, links, radio) and to Home Assistant's search action. The web app's own search needs a signed-in account, whose storefront wins.
- The add-on's `country` option is removed (the only install so far is the owner's). Automatic means `ROOMENCORE_COUNTRY` if set, else Home Assistant's country, else `us`.

### Docs
- New `docs/guides/https.md`:
  - DNS: choose a name, point it at the server's LAN address (public record or router DNS), reserve the address in the router, DNS rebinding protection, how to check.
  - Home Assistant: the Let's Encrypt app with a DNS challenge (the server is not reachable from the internet), Cloudflare and DuckDNS examples, `certfile`/`keyfile`, and an automation that renews by starting the app regularly. Verified against the app's current documentation.
  - Docker: certbot in a container with a DNS challenge, the volume mount, the two variables, renewal. Reusing an existing certificate or reverse proxy.
  - Install on the phone, pair with a code, and troubleshooting by the problem shown on the page.
- `guides/install.md`: a first-time checklist (install, token, fixed address, HTTPS, music account, phones). `api.md`, `openapi.json`, add-on `DOCS.md`, `docs/README.md`, backlog, roadmap follow.
- All examples generic (`roomencore.example.com`, `192.168.1.x`).

## Left to the builder
Exact wording, sheet layout, how file changes are detected (polling is fine).
