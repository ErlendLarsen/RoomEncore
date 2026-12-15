# Spotify sign-in with a relay page (design)

Date: 2026-12-15. Status: awaiting approval.

## Intent
Anyone running RoomEncore (public use, HA add-on) should get the full Spotify feature set with a sign-in that is one tap on a phone or computer, with tokens kept only on their own server. Today the dev-app sign-in ends with the user copying a `127.0.0.1` address out of the browser and pasting it back. That is the roughest step.

## Why not something simpler
- Spotify accepts only https or loopback redirect addresses. A phone's loopback is not the server, so the server cannot catch the redirect itself.
- A shared RoomEncore Spotify app is not possible: developer mode allows 5 hand-added users.
- The Sonos link alone cannot edit playlists or list their tracks.
So each household still creates its own free Spotify developer app (owner needs Premium). The design makes that, and the sign-in after it, as easy as possible.

## Approaches considered
- A. Guided setup, one-tap "Paste & finish" from the clipboard. No hosting. Still copying from a phone address bar.
- B. Guided setup plus a static relay page (**chosen**). Spotify redirects to a page on the project's static site, which forwards the browser to the user's own server. No paste. Costs keeping one static page online; paste stays as fallback.
- C. Sonos link only. Rejected: read-only.

## Goals
- Sign-in from a phone or computer with no copying after the one-time app setup.
- In-app setup guide for the Spotify developer app (steps, copy buttons for the redirect address).
- Sonos link stays available as the simple option, with the reduced feature set stated plainly in the app and docs.
- Tokens, verifier and codes never leave the user's server and browser.

## Non-goals / anti-goals
- No RoomEncore-run backend, no shared Spotify app, no secrets in the repo.
- Not a failure to keep the paste-back path: it stays, it is the fallback.
- No change to playback (always through the Sonos-linked Spotify) or to how the slot picks a provider.

## Design

### Sign-in flow (relay)
1. Wizard: user enters the Client ID. The app shows the relay address and the paste address, each with a copy button, to add as Redirect URIs in the Spotify dashboard.
2. The web app calls `POST /music/accounts/spotify/connect` with `client_id`, `mode: "relay"` and `origin` (its own `location.origin`). The server builds the authorize URL with `redirect_uri` = the relay address and `state` = random value plus the origin (base64url). It keeps the PKCE verifier and state in memory as now.
3. The user approves on Spotify. Spotify redirects to the relay page with `code` and `state`.
4. The relay page (static HTML and a few lines of JS, no storage, no network calls) reads `state`, decodes the origin and navigates the browser to `<origin>/spotify-callback?code=…&state=…` (a web app route, so the user's existing session token is used). It shows the target address for a moment with a Cancel button.
5. The web app route sends the full address to the server, which checks `state`, exchanges the code with the verifier, and stores the refresh token. Then it routes back to Music accounts.

The browser that returns may not be the one that started: an installed phone app (PWA) often opens Spotify's page in the system browser, which has no RoomEncore session. So the finish step is a narrow public route, `POST /api/v1/music/spotify/finish`, that needs no bearer token: it is authorised by the unguessable `state` of the one pending attempt (single use, expires after 10 minutes, in memory only). It does nothing else. The existing authenticated `complete` stays for paste mode. *(My call; the builder confirms the security reasoning with a test that a wrong or reused `state` is refused.)*

### Paste fallback
The redirect address used is stored with each pending attempt, and the token exchange reads it from there. `mode: "paste"` keeps today's `127.0.0.1:8585` redirect and the paste field. The sheet offers it under "Trouble signing in?" and also falls back to it if the relay page never returns within the attempt's lifetime.

### Relay page rules
- Forwards only to http or https origins whose host is a private or local name (RFC 1918 and link-local addresses, `localhost`, `.local`, `.home.arpa`, single-label names) or any https origin (HA behind Nabu Casa). Anything else shows an error and no redirect. (Builder to settle exact rules and test them.)
- It never stores or logs the code. The code is useless without the PKCE verifier, which stays on the server.
- Fixed path, versioned only by adding new paths, because users register the exact address in their dashboard.

### Coexistence and honest labelling
- The slot already prefers the web API when signed in and uses the Sonos link for Discover, albums, artists, links and playback. Keep that.
- Accounts sheet: show both options at once. Remove the "Disconnect first" gate for adding the dev app on top of the Sonos link. Disconnect still clears both, as today.
- Under Spotify show a plain feature list:
  - With your own developer app: playlists open to tracks and can be edited, liked songs, save from the player, recently played, plus everything the Sonos link gives.
  - Sonos link only: search, library lists (playlists, albums, liked songs) that play whole, Discover; no playlist editing, no opening Spotify playlists to their tracks, no saving, no recent plays.
- Copy to be short and the same in the app and `docs/guides/accounts.md`.

### Where RoomEncore is reached
The add-on is reached on its own port (no Home Assistant ingress), so `location.origin` is the full base of the web app. Relay mode is not offered when the page is reached through a path prefix (ingress or a reverse proxy sub-path); those users use paste. *(My call.)*

### Hosting
The relay is a static file in the repo (`site/spotify-callback/index.html`), published by GitHub Pages. GitHub Pages is not enabled for the repo today (the Pages API returns 404), so enabling it is a manual step by the owner and the final relay address is not fixed until then. The code reads the relay address from one constant.

## Docs (part of the change)
`docs/guides/accounts.md` (new wizard, relay, fallback, feature comparison, troubleshooting), `docs/api.md` (`connect` gains `mode` and `origin`; complete unchanged; the new web route), `docs/guides/web-app.md` if the sheet flow is described there, and `docs/backlog.md` (remove the redirect item).

## Constraints
Spotify developer-mode limits stay (Premium owner, 5 users, 10 search results, owned or collaborative playlist items). Spotify may change rules again; the paste fallback and Sonos link keep working then.

## Left to the builder
Exact relay host rules, wizard layout and copy, state encoding, attempt expiry, tests (FakeBackend; relay page tested with a small JS test), the web route name.

## Open for the owner
Enable GitHub Pages for the repo (or choose another static host) and confirm the final relay address.
