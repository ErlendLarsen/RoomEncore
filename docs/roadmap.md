# RoomEncore roadmap

The roadmap lives here, in the repo. It replaces the old HTML roadmap artifact (decision 87).
Each milestone goes brainstorm → spec → plan → TDD → review → release. Specs are in
`docs/superpowers/specs/` and plans in `docs/superpowers/plans/`.

## Done

| # | Item | Release | Notes |
|---|------|---------|-------|
| 1 | M3 v2: music providers (Sonos local, Spotify, Apple Music) | 0.5.0 | |
| 2 | Hardening | 0.5.1 | M1/M2 deferred bugs, iPhone look backlog, Apple country from HA, Pillow alert |
| 3 | M5a: automations + settings panel | 0.6.0 | PR #11 |
| 4 | M5b: play history + suggestions | 0.7.0 | PR #14 |
| 5 | Scene extras: crossfade, sleep timer, EQ | 0.8.0 | PR #17 |
| 6 | Small HA cards: now playing, queue, search, playlist | 0.9.0 | PRs #20, #21 |
| 7 | Media list for dashboards: `GET /media`, `roomencore.get_media`, `custom:roomencore-media` | 0.10.0 | PR #23 |
| 8 | Automation extras: skip reasons, duplicate + test run, away mode, TV ungroup/regroup, templates, presence blueprint | 0.11.0 | PRs #28–#33 (also history raw-ref fix, #26) |
| 8a | Owner requests: House dashboard (8a.2a–c), app refinement (8a.3a–c); 8a.4 spike done | 0.12.0 | PRs #37–#39, #41–#43; spike #40 closed |
| 9 | M6: party queue, guest page, phone pairing, HA party switch + card | 0.12.0 | PRs #44–#47 |
| 8a.3d | Layout pass (side pane, wide cap, quiet empty states); Library All + per-service suggestions | 0.12.1 | PR #49 |
| 8a.3 | PWA layout: shell with four destinations, mini player everywhere, Library chips, Discover/System/Search page, Settings rows, player menu, wide side column, Duo hinge, pop-up backdrop fix | 0.13.0 | PRs #51–#60 |
| 10 | View album and View artist, artist page | 0.17.0 | PR #82 |
| 11 | Albums open from every screen with one-tap play; Start Radio | 0.18.0 | PRs #84, #85 |
| 12 | View album, View artist and Start Radio for Apple Music | 0.19.0 | PR #87 |
| 13 | Manage playlists: create, rename, delete (row menu, Edit mode, New playlist in the Library) | 0.20.0 | PR #89 |
| 14 | HTTP and HTTPS on one port, link to the https address, real error on address save | 0.22.0 | PR #2 |
| 15 | Guided HTTPS setup: System › HTTPS page, country in Settings, [HTTPS guide](guides/https.md) | 0.23.0 | PR #4 |
| 16 | Other music services from the Sonos app (browse, search, play), your own Radio and per-service sections on Home, better search | 0.24.0 | PRs #7, #8 |
| 17 | Radio and podcast players, publish dates, podcasts outside the music queue with Your queue and Resume, stream fallback for services not added in the Sonos app | 0.25.0 | PR #9 |
| 18 | Date format setting; fixes for Spotify developer-app search, the Your queue layout and dates on folders | 0.25.1 | PR #10 |
| 19 | The log says why Spotify refused a request | 0.25.2 | PR #11 |
| 20 | Simpler Spotify setup: one login that finishes by itself, developer app as an extra, Discover Weekly can be added back | 0.26.0 | PR #12 |
| 21 | Show more under search results, resume position kept across restarts, clearer error logging | 0.26.1 | PRs #14 to #17 |
| 22 | Lists load the next page as you scroll; played songs leave the queue by themselves (Clear played, Show all in Your queue); drag a queue row to reorder | 0.27.0 | PRs #18, #19 |
| 23 | Every limited list loads more as you scroll; UI polish across phone, iPad, desktop and a dual-screen Duo (sheets, tab bar, switches, 44px targets) | 0.28.0 | PR #20 and this release |
| 24 | No dead player controls, iPhone Duo side column, loading and error states, narrow dashboard cards, contrast; Home list and shuffle fixes | 0.29.0 | PRs #24 to #30 |
| 25 | Fixes from live use: pinned player, solid pages, steady cover swipe, quiet queue reloads, sharper Apple Music art; layouts for any number of speakers | 0.29.1 | this release |

## Next

Nothing queued.

### Running a slice

One slice per session.

1. **Read little.** Read this section, `.claude/handoff.md`, and only the parts of the code the slice touches (grep, then read line ranges). Check `.superpowers/sdd/<plan>/progress.md` before redoing work.
2. **Branch** `feat/<name>` off an up-to-date `main`.
3. **Spec:** about one page, at `docs/superpowers/specs/<date>-<name>-design.md`.
4. **Plan:** 5 tasks at most, at `docs/superpowers/plans/<date>-<name>.md`. If it needs more, split the slice first.
5. **Build** with subagent-driven development: one sonnet implementer per task, test first, using `FakeBackend`. The main session only writes briefs, reads short reports and keeps the ledger. One review at the end.
6. **Verify:** `uv run pytest -q` and `uv run ruff check` in `server/`, the web tests, and the integration tests if HA code changed.
7. **Ship:** open a PR to `main` and ask the owner before merging.
8. **Close out:** update this file, then rewrite `.claude/handoff.md` (about 15 lines: what shipped, the PR, what's next, and anything open). The next session starts from that file.

## Later

- **Duo held sideways (stacked segments).** `vertical-viewport-segments: 2` is not handled; the layout spans the fold (decision 194).
- **Pages and sheets off the hinge.** Pushed pages, sheets and pop-ups still span both screens on a dual-screen device (decision 194).
- **Full Spotify integration.** Spotify linked only through Sonos is search-only: its playlists can't be listed, opened or edited, and its songs go to Sonos playlists. Work out a way to integrate fully (the developer app as the default, or another route) so playlists, library and editing behave as in Spotify's app.
- **Import Sonos alarms.** Deferred at the owner's request on 2026-11-25 (decision 88).

8a. **Owner requests (2026-11-25).** These are four separate projects, each with its own brainstorm, spec and PR. Order agreed 2026-11-26: 8a.1 → 8a.2 → 8a.3 → 8a.4.
   - ☑ **8a.1 Docs.** Full API reference, user guides and an HA integration guide, written for developers and AI agents (decision 83). From now on, docs are updated in the same PR as the change (rule in `CLAUDE.md`).
   - ☑ **8a.2 House HA dashboard.** Refine the dashboard linked to "House" (not the other dashboards). The Music page keeps the full panel (decision 62).
     - ☑ **8a.2a Layout and entities.** The panel pads by the measured dock, follows the card's width (wide from 700px), fills to the bottom edge on iPhone; the House card moves to RoomEncore entities; the Sonora view goes and the title becomes "House dashboard" (decisions 116–119).
     - ☑ **8a.2b Music features.** Suggestions; an easier EQ with sub (only when the system has one) and surround (music and TV levels); a playlist overview; a service picker in Search (decisions 120–123).
     - ☑ **8a.2c Format badges.** Small text chips (Dolby Atmos, Dolby Digital, Multichannel PCM, Stereo PCM, Lossless, Hi-Res) on now playing and the house stage, from the TV input format and the track metadata; `audio_format` on the group state and as an HA attribute (decisions 124–127).
   - ☑ **8a.3 App refinement.** The owner finds the app unfinished: it looks odd on the dual-screen phone (both screens) and on desktop.
     - ☑ **8a.3a Device layouts.** Phone, compact (dual-screen phone closed), split (Duo open, iPad) and wide (desktop, side menu, capped content), picked by measured size, never the user agent ([guide](guides/web-app.md#layouts), decisions 128–132).
     - ☑ **8a.3b Editable Home.** Settings › Home picks which sections show (recently played, suggestions, playlists, favourites), from which provider or play history, and in what order; a household setting at `/settings/home` with a live default ([guide](guides/web-app.md#home), decisions 133–138).
     - ☑ **8a.3c Spotify in Search/Library.** Spotify linked through Sonos gets a Library tab (playlists, albums, liked songs) by browsing the service through Sonos, with the library folders found by name; the same kinds as the developer-app sign-in, which stays preferred when both are linked ([guide](guides/web-app.md#library), decisions 139–143).
     - ☑ **Background toggle.** Settings → Appearance → Background: Artwork / Plain, per device ([guide](guides/web-app.md#background), decision 159).
     - ☑ **8a.3e Shell.** Home, Library, Discover, System; Search button; side menu on the right (PR 03a)
     - ☑ **8a.3f Status corner and mini player everywhere** (PR 03b, decisions 166–167)
     - ☑ **8a.3 PR 5, Library chips.** Library: service tabs on top, kind chips under them (Music services is a button at the end of the tab row; decision 168).
     - ☑ **8a.3g Discover, System and Search page** (PR 06, decisions 169–173; [guide](guides/web-app.md#discover))
     - ☑ **8a.3h Settings rows** (PR 07, decisions 174–179; [guide](guides/web-app.md#settings))
     - ☑ **8a.3i Player menu** (PR 08, decisions 180–184; [guide](guides/web-app.md#player))
     - ☑ **8a.3j Wide side column** (PR 9, decisions 185–190; [guide](guides/web-app.md#two-columns-split-and-wide))
     - ☑ **8a.3k Duo hinge** (PR 10, decisions 191–194; [guide](guides/web-app.md#two-columns-split-and-wide))
     - ☑ **Pop-up backdrop fix.** The page behind and the backdrop stay still while a sheet or pushed page scrolls (decision 195).
   - **8a.4 Apple Music sign-in, phone-friendly.** Music Assistant serves its own MusicKit JS page, which calls `music.authorize()` and POSTs `music-user-token` back to its server. That page uses a developer token MA has registered and bundles. We only have the scraped web-player token (`iss: AMPWebPlay`), which is probably limited to music.apple.com. **Spike 2026-11-26 (draft PR #40):** confirmed origin-locked to apple.com, so (b) is dead; (a) needs the owner's own MusicKit key.
     - Options: (a) the owner's own Apple Developer MusicKit key, so we sign our own token and serve the same kind of page; (b) a spike: does the scraped token work with MusicKit JS from our origin; (c) the owner's idea, a hidden browser that logs in and copies the cookie. (c) is heavy: Chromium in the add-on, the Apple password and 2FA pass through us, and it breaks when Apple's page changes.
     - Spike (b) first, then (a).

9. **M6, party queue** ([spec](superpowers/specs/2026-11-26-m6-party-queue-design.md), decisions 144–158). One stacked PR per slice:
   - 6.1 Server: one party at a time, guest join link with a guest token, limits per guest (waiting, total), approval, moderation (approve, reject, remove, block), `party_changed`.
   - 6.2 Web: guest page `/party`, host party sheet with the QR and requests.
   - 6.3 Phone pairing: a 6-digit code and QR from a signed-in device.
   - 6.4 HA: policy rows, a party switch, the `custom:roomencore-party` card, and the party QR on the House dashboard.

   Status: 6.1 ☑ · 6.2 ☑ · 6.3 ☑ · 6.4 ☑ (PRs #44–#47, merged; released 0.12.0)

## Known follow-ups

- On a real iPhone, check the sheets after the 17pt body change, and the landscape safe-area insets (`docs/backlog.md`).
- Untested on hardware: the aarch64 add-on image.
- Not yet checked: the HA card used by a real non-admin user.

## Feature ideas (to brainstorm, after 9)

Collected 2026-11-26 from Sonify, the Sonos app and Music Assistant. Not agreed yet: each one is brainstormed before it goes into Next. Items already shipped or planned are left out: crossfade, sleep timer, EQ, party queue, alarms import.

| Idea | Seen in | Note |
|---|---|---|
| Like / save the current track to the service | Sonify | Spotify `PLAYLIST_EDIT` scope exists |
| Group volume "sync" (match all speakers in one tap) | Sonify | |
| Startup page you pick (any service's browse page) | Sonify | overlaps 8a.3 editable Home |
| Swipe actions: play next / add to queue | Sonify | |
| Queue mass edit (multi-select, remove, move) | Sonify | |
| Playlist management: create, rename, delete, sort, search | Sonify | per provider capability |
| Lock screen / Control Center control, hardware volume keys | Sonify | PWA: Media Session API only; volume keys likely impossible on the web |
| Announcements / TTS that pause, speak and resume | Music Assistant | the most-loved MA feature in HA; we never stream, so via Sonos clip/`play_uri` + snapshot |
| Transfer playback to another speaker (move the queue) | Music Assistant, Sonos app | |
| "Don't stop the music" (refill the queue with similar tracks) | Music Assistant | Spotify recommendations |
| Assist / voice: "play X in the kitchen" | Music Assistant | an HA intent or LLM tool on `roomencore.play` |
| Household profiles (whose history, whose suggestions) | Music Assistant 2.7 | |
| Volume limits per speaker / quiet hours | Sonos app | |
| Line-in / TV source switch | Sonos app | |
| Remote access without the HA tunnel | Music Assistant 2.7 (WebRTC) | |
| Switch Spotify between the owner's Developer app and the Sonos-linked account | owner | review later |
