# HTTP and HTTPS on one port

## Why
HTTPS is there so the web app can be installed. Today a certificate turns plain `http://` off, so old bookmarks and local API calls fail with no explanation.

## Goals
- With a certificate set, port 8584 answers both HTTP and HTTPS, including WebSockets.
- Over `http://` the normal app works and shows a small link to the `https://` address.
- A failed save of the public address shows the real reason.

Not in scope: guided certificate setup, redirecting or refusing HTTP, a second port.

## Approaches
1. **One port, detect per connection (chosen).** Peek the first byte (`0x16` is TLS) and hand the socket to uvicorn with or without TLS. Tested with a throwaway script: http, https, ws and wss work and the caller's address is kept.
2. Second port for HTTPS: standard settings only, but changes the address people install from and adds a port.
3. Forwarder in front of the server: hides caller addresses, which guest and pairing rate limits use.

## Design
- **Server:** a small module of its own, used only when both certificate files exist. Without them nothing changes. A connection that sends nothing is closed after a timeout and never blocks others. Shutdown stays clean.
- **uvicorn and updates:** this relies on uvicorn internals (`Config.http_protocol_class`, `Server.server_state`, lifespan state), which have no stability promise. **An uvicorn upgrade can break it.** A test starts the real server and calls it over http, https, ws and wss, so a breaking upgrade fails the tests. The module says this in a comment.
- **Address:** `GET /health` gains `https_url` (string or null). It is the public address if that is `https`, else the first non-wildcard DNS name in the certificate with the request's port, else null.
- **Web app:** on an `http:` page with an `https_url`, Home shows one line, "Install the app: open the https address". It can be dismissed, remembered per device.
- **Save error:** Settings and the party sheet show the server's message, or "Couldn't reach RoomEncore" when there is no answer.
- **Home Assistant:** no change. The add-on still announces HTTPS to the integration.
- **Docs:** `api.md` (health), `guides/install.md`, add-on `DOCS.md`, `integration.md`, backlog. They must no longer say "HTTPS only".
