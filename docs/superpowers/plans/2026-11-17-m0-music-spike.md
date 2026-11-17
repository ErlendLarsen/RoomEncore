# M0 Music Search Spike Implementation Plan

> **For agentic workers:** This is a throwaway spike, run interactively with the user on the home LAN. No TDD, no review gates. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find out which way RoomEncore can search Apple Music and Spotify and play results on the user's Sonos speakers, without users needing developer accounts.

**Architecture:** One-off Python scripts using SoCo against the real household. The outcome is a findings note that decides how the music layer (M3) is built.

**Tech Stack:** Python 3.12+, `uv`, SoCo (latest release).

**Spec:** `docs/specs/2026-11-17-roomencore-design.md` (§5 Constraints: music search; §9 milestone 0)

## Global Constraints

- Run from the user's Mac on the same LAN as the speakers. Speakers: living room, kitchen, bathroom (Sonos S2). The HomePod is not Sonos and is ignored.
- Never commit tokens or account data. Spike token files go in `spike/.tokens/` (gitignored).
- Throwaway: code lives in `spike/` and is never imported by the product.
- Playback tests use low volume (≤ 0.2) on the living room speaker, and the user is told before anything plays.

## Review Focus

Not applicable (spike). The findings note is the deliverable.

---

### Task 1: Discovery and linked services

**Files:**
- Create: `spike/pyproject.toml` (deps: `soco`), `spike/m0_services.py`, `.gitignore` entry `spike/.tokens/`

- [ ] **Step 1:** `m0_services.py` discovers speakers (`soco.discover()`), prints each room's name, uid, IP and model, and its group coordinator.
- [ ] **Step 2:** It prints the services available to the household and the ones subscribed (`soco.music_services.MusicService.get_subscribed_services_names()`). Confirm that "Apple Music" and "Spotify" are listed.
- [ ] **Step 3:** Run it with `uv run --project spike python spike/m0_services.py`. Expected: 3 Sonos rooms and both services listed. Paste the output into the findings note.

### Task 2: SMAPI search with a linked token

**Files:**
- Create: `spike/m0_search.py`

- [ ] **Step 1:** For each service (`"Apple Music"`, `"Spotify"`): create `MusicService(name, token_store=<JSON file store in spike/.tokens/>)` and print `available_search_categories`.
- [ ] **Step 2:** Try `search("tracks", "Fleetwood Mac Dreams", count=5)`. If it raises an auth error, run the device/app-link flow: `device_or_app_link_auth_part1()` prints a URL, the user opens it and logs in, and the script then calls `device_or_app_link_auth_part2(...)` and retries the search.
- [ ] **Step 3:** Record for each service: whether linking worked, how many steps it took the user, and whether search returned results with item ids/URIs. Also record how long the token lasts, if visible.

### Task 3: Play a search result and a share link

**Files:**
- Create: `spike/m0_play.py`

- [ ] **Step 1:** Take the first track result from Task 2 and add it to the living room queue with SoCo (`add_to_queue` with the result's DIDL item), then play it. Record: did it play, and how long from call to sound.
- [ ] **Step 2:** Play an Apple Music share link (album URL the user picks) with `soco.plugins.sharelink.ShareLinkPlugin(device).add_share_link_to_queue(url)`. Record the result.
- [ ] **Step 3:** Play a Sonos favourite (`device.music_library.get_sonos_favorites()`, first Apple Music item). Record the result.
- [ ] **Step 4:** Check the queue in Sonify at the same time. Confirm that the items added appear there (shared queue).

### Task 4: Findings and decision

**Files:**
- Create: `docs/spikes/2026-11-17-m0-music-search.md`

- [ ] **Step 1:** Write a table: path × service (SMAPI search, share link, Sonos favourites) → works / partly / no, with notes on user effort and latency.
- [ ] **Step 2:** Write the decision: which path the M3 music layer uses for Apple Music and for Spotify, chosen from the spec's §5 fallback order when the primary path fails.
- [ ] **Step 3:** Commit the findings note and spike scripts (no tokens): `git add spike docs/spikes .gitignore && git commit -m "spike: M0 music search findings"`.
