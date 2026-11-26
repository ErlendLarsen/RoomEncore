# M6 Party queue and phone pairing — design

Date: 2026-11-26 · Roadmap item 9 · Decisions 144–158 · Owner away: every call here is logged in
`docs/superpowers/away-decisions-2026-11-26.md`.

## Intent

Guests at a party scan a QR code, type their name, search one music service and add songs to
one room's Sonos queue, within limits the host sets. The host can make every request wait for
approval, remove a guest's songs and block a guest. Separately, a signed-in device can show a
short code and QR so a new phone joins the household without pasting the API token. At the
end the House dashboard in HA shows the party QR.

We never stream audio: a guest's song is a normal Sonos queue item (spec rule).

## Slices (one PR each, stacked on #43)

| Slice | What | Branch |
|---|---|---|
| 6.1 | Server: party, guests, limits, moderation, ws event, docs | `feat/m6.1-party-server` |
| 6.2 | Web: guest page `/party`, host party sheet with QR and requests | `feat/m6.2-party-web` |
| 6.3 | Phone pairing code + QR (server + web) | `feat/m6.3-pairing` |
| 6.4 | HA: policy rows, party switch, `custom:roomencore-party` card, dashboard QR | `feat/m6.4-party-ha` |

## Party model (server, 6.1)

One party at a time (decision 144). Stored in SQLite so a restart keeps it.

- **Party**: `group_id` (the room it plays in), `service` (provider id guests search, e.g.
  `spotify`), `code` (random 128-bit url-safe string, in the join link), `approval` (bool),
  `max_waiting` (songs a guest may have waiting, default 3, 1–20), `max_total`
  (per guest per party, `null` = no cap, 1–200), `started_at`.
- **Guest**: `id`, `name` (1–30 chars, trimmed), `token_hash` (sha256 of the guest token),
  `blocked` (bool), `joined_at`.
- **Request**: `id`, `guest_id`, `ref`, `title`, `artist`, `art`, `uri`,
  `status` (`pending` | `queued` | `rejected` | `removed`), `created_at`.

Starting a party when one exists replaces it (old guests' tokens stop working). Stopping
deletes guests and requests. "New link" rotates `code` only; joined guests stay.

**Waiting** = a guest's `queued` requests whose `uri` is still in the room's queue after the
current track, plus their `pending` ones (decision 147). Checked from the backend queue on each
add, so a song counts until it starts playing. `max_total` counts `pending` + `queued` (not
rejected or removed).

Approved and auto-queued songs are appended to the end of the queue (decision 146), using the
same path as `POST /groups/{id}/queue/items` with `mode: "add"`.

## API (6.1) — all under `/api/v1`

Host routes use the normal API token. Guest routes use a guest token. The guest token is never
accepted on host routes, and the API token is not needed on guest routes (decision 145).

Host:
- `GET /party` → `{active: false}` or `{active: true, group_id, service, approval,
  max_waiting, max_total, started_at, code, join_path: "/party#c=<code>", join_url,
  guests[], requests[]}`. `join_url` is built from the `public_url` setting, else the
  request's base URL. `requests` are newest first, last 100.
- `PUT /party` body `{group_id, service, approval?, max_waiting?, max_total?}` → start or
  update. If a party is active and only settings change, guests stay; changing `group_id` or
  `service` also keeps guests. Returns the party.
- `DELETE /party` → 204, ends it.
- `POST /party/code` → rotates the code; returns the party.
- `POST /party/requests/{id}/approve` → queues a pending request. 409 if not pending.
- `POST /party/requests/{id}/reject` → 204.
- `DELETE /party/requests/{id}` → removes a queued song from the Sonos queue if it is still
  waiting there (first match after the current track) and marks it `removed`; 204.
- `PUT /party/guests/{id}` `{blocked: bool}` → block/unblock. Blocking rejects that guest's
  pending requests (decision 150).
- `PUT /settings/public-url` `{url: string | null}` — base for join links (http/https URL,
  no path beyond `/`), shown in `GET /settings` as `public_url`.

Public (no token):
- `POST /party/join` `{code, name}` → `{token, guest: {id, name}}`. 404 `not_found` when no
  party or wrong code. Rate-limited: 10 joins per minute per client IP, then 429 (decision 149).

Guest (bearer guest token; 401 if unknown, 403 `blocked` if blocked):
- `GET /guest/party` → `{room, service, approval, limits: {max_waiting, max_total},
  now_playing: {title, artist, art} | null, mine: [requests], waiting: n, total: n}`.
- `GET /guest/search?q=&limit=` → tracks only, from the party's service:
  `{items: [{ref, title, artist, album, art}]}`.
- `POST /guest/requests` `{ref}` → 201 with the request (`pending` or `queued`). Errors:
  422 `limit_waiting`, 422 `limit_total` (detail says the limit), 403 `blocked`,
  404 `not_found` (no party), 400 `invalid_request` (ref not a track of the party's service).

WebSocket: hosts get `{"type": "party_changed"}` whenever party, guests or requests change
(decision 152). Guests poll `GET /guest/party` every 5 s; no guest websocket (decision 151).

Errors use the existing `{error, detail}` shape. New error codes: `limit_waiting`,
`limit_total`, `blocked`, `rate_limited`.

## Web (6.2)

- **Guest page** at `/party` (same bundle, separate entry view, no API token): reads `#c=`,
  asks for a name, stores the guest token in `localStorage` (`roomencore.guest`), then shows
  now playing, a search box, results with "Add", "Your songs" with status, and the remaining
  limit. Clear error copy for each error code. Works at 320px.
- **Host party sheet**: from Settings → "Party". Start: pick room and service, approval
  toggle, the two limits. While active: QR of `join_url` (with the link text and Copy), new
  link, end party, pending requests with Approve/Reject, recent songs with Remove, guests with
  Block. Updates on `party_changed`.
- **QR**: `qrcode-generator` (MIT, no deps) wrapped in one `qr.ts` helper that returns an SVG
  string; used by the web app and the HA card (decision 153).

## Phone pairing (6.3)

- `POST /pairing` (API token) → `{code: "123456", expires_at, pair_url}`; `pair_url` is
  `<base>/#pair=<code>`. 6 digits, valid 5 minutes, single use, at most 5 live codes
  (decision 155).
- `POST /pairing/claim` (public) `{code}` → `{token}` (the API token). Wrong or expired: 404.
  Rate limit: 5 failed claims per minute per IP, then 429; after 20 failed claims in total all
  live codes are cancelled (decision 156).
- Web: Settings → "Add a phone" shows the code big, the QR of `pair_url` and a countdown. The
  pairing view gains "Enter a code from another device", and `#pair=` in the URL claims
  automatically. The pasted-token path stays.

## HA (6.4)

- `policy.py` rows: `GET /party`, `PUT /party`, `DELETE /party`, `POST /party/code`,
  approve/reject/delete requests, `PUT /party/guests/{id}`: start/end/settings are admin;
  approve/reject/remove/block are not admin (decision 157). Pairing routes are not exposed
  through HA (a token leak path).
- `switch.roomencore_party` (on = active; turning on starts with the last settings, or the
  first group and first search service). Attributes: `join_url`, `pending`, `guests`.
- `custom:roomencore-party` card: QR of `join_url`, room, pending requests with
  Approve/Reject. Config: none required.
- House dashboard (House dashboard): a party QR card on the Music page or a pop-up, set up at
  the end once the server and integration on HA carry M6 (decision 158).

## Non-goals

Guest voting, skip votes, per-guest play-next fairness, guest websocket, more than one party,
guest access to anything but search, request and status.

## Testing

Server: `FakeBackend`, TestClient; limits, block, rotate, approval, rate limits, token scope
(guest token on a host route → 401). Web: vitest for the guest model, qr helper and pairing
claim. HA: policy tests and a switch test. Docs: `docs/api.md` headings (guard test),
`docs/guides/party.md`.
