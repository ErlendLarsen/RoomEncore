# RoomEncore: local controller for Sonos speakers (design)

Status: draft for approval · 2026-11-17 · Name: **RoomEncore** (HA domain, packages and image: `roomencore`). Checked 2026-11-17: free on GitHub, PyPI, npm, HACS, Docker Hub; roomencore.com is taken. Trademark search still to do before going public.

## 1. Intent and why

Sonos owners who use Home Assistant (HA) jump between apps today. Sonify (sonify.cloud) is an excellent Sonos controller with fast control, a real queue, and unified search across Apple Music, Spotify and other services, but it does not integrate with HA. HA's own options are scattered single-purpose pieces: the core Sonos integration, separate Spotify integrations, and dashboard cards. Music Assistant ties things together but feels laggy on Sonos, because it is the player: it streams audio to the speakers. Its Apple Music support is also weak.

We build one open-source, locally running Sonos controller that:
- feels as smooth as Sonify, as an installable web app (PWA);
- exposes everything it can do (search, playlists, queue, suggestions, scenes, control) through an API, so HA dashboards and automations can use any piece, and other clients (iOS Shortcuts, openHAB later) can too;
- keeps the Sonos speakers as the player. The speakers fetch music directly from the services. This is what makes it fast, and it keeps us in sync with Sonify and the Sonos app, which can still be used alongside it.

Audience: HA users, distributed open source through HACS (integration) plus a Docker image (server). The server must also be usable without HA.

## 2. Goals

1. **Smooth web app (PWA)**, installable on iPhone or Android home screens and usable as "the app". Must-have interactions:
   - swipe actions on tracks: swipe one way to Play Next, the other way to Add to Queue (configurable);
   - grouping speakers in at most 1–2 taps (tick rooms, or a preset group);
   - quick switching of which speaker or group is being controlled, always visible;
   - add a track to a playlist (Sonos playlists, and service playlists where Sonos allows editing);
   - view the queue and reorder or remove items, with start times;
   - reasonable search across the services linked in the Sonos household, grouped by service;
   - a home screen with favourites, recently played, playlists, scenes and suggestions.
2. **A complete API**: every web-app capability is available over a documented HTTP + WebSocket API. The web app uses only this API, with no private endpoints.
3. **HA integration (HACS)** that connects to the server and exposes:
   - rooms and groups as `media_player` entities, through our server, so the core Sonos integration is not required;
   - scenes as HA entities, usable from automations (for example, the HA "Dinner" scene triggers `roomencore.play_scene: dinner`);
   - HA actions that return data: `search`, `get_queue`, `get_playlists`, `get_favorites`, `get_suggestions`, `get_recent`, plus actions that change things (`play`, `enqueue` [next/end/replace], `group`, `ungroup`, `add_to_playlist`, `play_scene`, `set_volume`);
   - dashboard cards (shipped in the same HACS repo) for at least: now playing with speaker switcher, queue, search, playlist/favourites list.
   - **UI direction: feels like Spotify's app.** Familiar music-app patterns: bottom tabs (Home / Search / Library), a persistent mini player that expands to full now-playing, artwork-led shelves on Home, fast type-ahead search with filter chips, long-press/swipe track menus, and a library with sort/filter. On top of that come the Sonos-specific ideas from Sonify: room and group switcher, grouping, per-room volume, scenes. We reuse common *interaction patterns* only. Spotify's look (logo, green-on-black brand style, iconography, exact layouts) is not copied, and the visual identity is our own.
4. **Scenes and automations on the server, and also in HA.** Standalone users (no HA) can create both in the web app. HA users can use ours, or build their own entirely in HA using our entities and actions. Both paths are first-class.
   - Server automations (first version): triggers on a time of day/weekday, sunrise/sunset (server location setting), a room starting or stopping playback, and a volume above a threshold. Actions: play scene, play source in rooms, set volume, pause all, group/ungroup. Exposed via the API, so HA and other clients can list, enable/disable and run them.
   - Server automations fire HA events (`roomencore_automation_ran`), so HA can react to them.
5. **Scenes** owned by our server: rooms, group, volumes, source (playlist, favourite or station), shuffle/repeat/crossfade, an optional sleep timer and EQ. Callable from the web app, the API, HA and iOS Shortcuts.
6. **Suggestions** on the home screen (later milestone): "usually played now" style lists, built locally from our own play history. Exposed as an API list and an HA action.
7. **Party queue** (later milestone): guests open a link or QR code, search, and add songs one at a time, with limits.

## 3. Non-goals

- **We never stream audio ourselves.** No transcoding and no proxying of music. The speakers always play from the service.
- No Sonos S1 support (S2 only, same as Sonify).
- No iPhone hardware volume button control. A web app cannot capture those buttons, and Sonify stays the tool for that.
- No cloud component, account or remote access in this project. Remote access is the user's problem, for example through HA's own remote access or a VPN.
- No use of Sonos's official cloud Control API: its terms require a separate licence for published apps.
- No home theatre settings (surround/sub levels, night mode) in early milestones.
- No sharing of Sonify's own scenes, automations or stats. Sonify has no API, so only Sonos-native objects are shared.

## 4. Anti-goals (failure even if it "works")

- Feels laggy: taps that wait on the network round-trip before the UI reacts, or a state that takes more than about 1 s to reflect changes made in Sonify or the Sonos app.
- Puts a second, competing queue in place of the speakers' own: our queue must be the Sonos queue, or Sonify and we diverge.
- Copies Spotify's brand look (logo, colours, icons, exact screens). The feel and patterns are fine.
- Copies Sonify: its code, layouts, icons, wording, screenshots, demo content or name. Using the same *features* is fine. Our visual design is our own.
- Uses Sonos or Sonify trademarks in the project name, logo or icon.
- Needs developer accounts (Apple, Spotify) from end users for basic search and playback.

## 5. Constraints

- **Sonos connection**: local network only, through the speakers' UPnP/SOAP interface, using the SoCo Python library (MIT). The speakers' local WebSocket API (port 1443, used by aiosonos, Apache-2.0) may be used where it is clearly better. Both are unofficial, and Sonos firmware updates can break things.
- **Music services** go through RoomEncore's provider layer (§7, M3 design `docs/superpowers/specs/2026-11-19-m3-music-design.md`). M0 settled the old SMAPI risk: the Sonos link (SMAPI) works for Spotify search and browse but cannot edit playlists, and does not work for Apple Music.
  - **Apple Music** no longer uses SMAPI, share links only or favourites. It uses the web-player provider: the music.apple.com web player's developer token (scraped, about 70 days) plus the user's `media-user-token` (about 180 days, pasted by the user), against `amp-api.music.apple.com` with an apple.com `Origin`. It is unofficial and can break at any time, so all of it stays inside the Apple provider.
  - **Spotify** keeps provider id `spotify` under two implementations: the Sonos link (default, no developer app, read-only) and an opt-in own developer app (Web API with PKCE). Developer mode limits apply: the app owner needs Premium, at most 5 users, redirect URIs https or a loopback literal (`http://127.0.0.1:PORT/…`), at most 10 search results per type per call, playlist items only for owned or collaborative playlists, recommendations best effort.
  - **Sonos playback** of a service item needs that household's account details (`sid`, `sn`, the DIDL `desc` token), discovered per household and service.
  - **Library edits** reach the Apple Music apps after about 3 s; the UI never assumes it can read back its own write at once.
  - **Secrets** (tokens, refresh tokens) live only in the data directory and are never sent to clients, logged or put in WebSocket events.
  - Provider calls are async (aiohttp); no new heavy dependencies.
- **Licence**: Apache-2.0 for all our code. Dependencies must be permissive (MIT/BSD/Apache).
- **Runs on modest home servers** (Raspberry Pi 4/5, NUC). The server should idle at low CPU and memory.
- **Networking**: the server needs UPnP event callbacks from the speakers, so Docker runs with `network_mode: host` (documented requirement, same as other Sonos tools).
- **Maintainer budget**: one person plus AI assistance, built in small milestones. Keep moving parts few.

## 6. Approaches considered

| | Approach | Trade-offs |
|---|---|---|
| A | Everything inside one HA integration (backend + panel/PWA served by HA) | One install, but tied to HA: can't be used without HA, restarts with HA, must follow HA's code rules. |
| **B (chosen)** | **Standalone server in Docker (API + web app) + thin HACS integration that connects to it** | Works without HA, an API reusable by other clients (openHAB, iOS Shortcuts, future integrations), own release pace. Costs two install steps for HA users, and the server needs its own auth. |
| C | Dashboard cards on top of the core Sonos integration | Least work, but no standalone app, no proper search or playlist editing. |

**Picked B** (user decision). It keeps the server usable without HA and future-proofs for other platforms and clients. Performance is equal in A and B, because in both the speakers play directly.

## 7. Architecture (decided parts)

```
 ┌──────────── Docker container (host network) ────────────┐
 │  roomencore server (Python, asyncio)                          │
 │   ├─ Sonos layer: discovery, UPnP event subscriptions,     │
 │   │   household state cache (SoCo)                         │
 │   ├─ Music layer: providers (Apple, Spotify, SMAPI, Sonos) │
 │   ├─ Features: queue ops, playlists, scenes, history,      │
 │   │   suggestions, party queue                             │
 │   ├─ API: HTTP (REST, OpenAPI) + WebSocket state stream    │
 │   └─ Serves the PWA static files                           │
 └───────────────────────────────────────────────────────────┘
        ▲ HTTP/WS                ▲ HTTP/WS          ▲ HTTP
   PWA (browser)          HA integration (HACS)   iOS Shortcuts, openHAB, …
                          └─ entities, actions, dashboard cards
```

- **Single source of truth**: the server keeps a live household model (rooms, groups, now playing, volumes, queue version), updated from Sonos UPnP events. All clients get state pushes over WebSocket. Clients never poll speakers.
- **Music provider layer** (M3): each service is a provider with `id`, `name`, `status()` and declared capabilities (`search`, `library`, `playlist_edit`, `save`, `stations`, `recommendations`, `recent`), plus `sonos_target(ref)` that turns an item into a Sonos URI and DIDL. A registry fans out search and looks up capabilities; the API and UI never branch on provider names. Items carry an opaque `ref` (`provider:kind:id`). Endpoints live under `/api/v1/music/…`, `/search` and `POST /groups/{id}/queue/items`; WebSocket pushes `music_accounts_changed` and `playlist_changed`.
- **Optimistic UI**: the PWA updates immediately on tap and reconciles with the pushed state.
- **Our persistent data** (scenes, play history, settings, tokens) is stored in one local SQLite file in a mounted volume.
- **Sonos-native objects stay in Sonos**: queue, Sonos playlists, Sonos favourites. Our scenes are ours.
- **Server stack** (builder may swap with reason): Python 3.12+, SoCo, an ASGI framework (FastAPI or Starlette), uvicorn, SQLite.
- **Web app / cards stack**: TypeScript, Vite. One shared API client package, used by both the PWA and the HA cards.
- **HA integration**: Python custom component; config flow (discover the server over mDNS/zeroconf or enter its URL, plus an API token); a WebSocket client to the server pushes state into entities.
- **Auth**: the server has an API token (generated on first run, shown in the web UI or logs). The HA integration and Shortcuts use the token. Web app login: token stored in the browser after a one-time pairing. Party-queue guests get a limited, expiring guest link.
- **Distribution**: Docker image (multi-arch amd64/arm64) on GHCR. HACS repo with integration + cards. Optionally later: an HA add-on wrapper repo that runs the same image, for HA OS users who want one-click install.

## 8. Repository layout (decided)

One git repo (monorepo), outside iCloud Drive:

```
server/            Python server package + tests
web/               PWA (TypeScript/Vite)
packages/client/   shared TypeScript API client (PWA + cards)
cards/             HA dashboard cards (TypeScript/Vite, built into the integration)
custom_components/roomencore/   HA integration (HACS requires this path at repo root)
docker/            Dockerfile, compose example
docs/              specs, plans, API docs
hacs.json, LICENSE (Apache-2.0), README.md, CLAUDE.md
```

## 9. Milestones (build bit by bit)

Each milestone ships something usable and is planned and built in its own session.

0. **Spike (throwaway):** on the user's real system, using SoCo: list the linked music services, get working SMAPI tokens for Apple Music and Spotify, run a search, and play a result on `media_player.living_room`'s speaker. Also test playing an Apple Music share link. **Exit criterion:** we know which search path works for Apple Music. This decides the music layer.
1. **Server core**: discovery, event-driven state model, transport, volume, grouping, queue read/reorder/remove/enqueue. REST + WebSocket API, Docker image.
2. **PWA shell**: speaker/group switcher, now playing, one-tap grouping, queue with swipe actions. Installable PWA.
3. **Music**: unified search, library browse, favourites, Sonos playlists, add to playlist.
4. **HA integration + cards**: config flow, media_player entities, data-returning actions, scenes, cards.
5. **Server automations** (web app editor + API) and **suggestions** from local history.
6. **Party queue.**

## 10. Copyright, licence and trademarks

- Our code: Apache-2.0. Dependencies must be permissive.
- Features are not copyrightable, so we are free to build them. **Do not copy** Sonify's code, UI layouts, icons, text, screenshots or demo data, and do not use its name. Do our own visual design.
- "Sonos" may appear only descriptively ("controller for Sonos speakers"), never in the project name, logo or icon. Add a "not affiliated with Sonos, Inc." line in the README.
- No music service API keys or secrets in the repo. If Spotify Web API fallback is used, each user supplies their own app credentials (Spotify developer terms).

## 11. Decisions from the design review (marked "my call" = proposed by Claude, open to change)

1. **Planning order** (my call): plan M0 in detail, then M1–M2 assuming the music layer is pluggable behind an interface. Plan M3+ after the M0 result. The user runs M0 together with Claude from the user's Mac on the home LAN, against the real speakers.
2. **Coexistence with HA's core Sonos integration** (my call): supported. Our entities live under our own domain and naming (e.g. `media_player.roomencore_living_room`) and never depend on the core integration. The README tells users they may keep or disable the core one. When the server is unreachable, our entities go `unavailable`.
3. **HTTPS and PWA** (my call): the server serves plain HTTP on the LAN by default. iOS and Android home-screen installs, full-screen standalone mode, and the manifest all work over HTTP. Service-worker features (offline shell, caching) are enabled only when served over HTTPS. HTTPS is optional and documented two ways: the user's own reverse proxy, or a user-provided certificate. Pairing: the web app shows a short pairing code, which the user approves by entering it, or the API token is pasted once. A QR code is a later nice-to-have.
4. **Freshness** (my call): transport, now playing, volume, grouping and queue changes are all event-driven (UPnP subscriptions) with a ≈1 s target. If a subscription fails or is dropped, that speaker falls back to polling every 5 s, and the server keeps trying to resubscribe.
5. **Scenes** (my call): server-side scene storage and `play_scene` move into **M4**, because the HA integration needs them. The first version covers rooms, group, volumes, source, shuffle and repeat. Crossfade, sleep timer and EQ come in a later milestone.
6. **HACS build output** (my call): CI builds the cards into `custom_components/roomencore/www/` and publishes a zip release (HACS `zip_release`). Built JS is not committed to `main`.
7. **Name / domain**: RoomEncore / `roomencore` (user decision).

## 12. Left to the builder

- Exact API resource design and naming, OpenAPI generation.
- Frontend UI framework choice (Lit, Preact, Svelte or similar). Must be lightweight and work for both PWA and HA cards.
- Visual design (own design, mobile-first, light/dark).
- Test strategy details: unit tests with a fake Sonos layer, plus a manual check on the user's real speakers per milestone.
- Dev loop: how the user's HA and speakers are used for testing; deploy steps.
- Suggestion algorithm details (milestone 5).
