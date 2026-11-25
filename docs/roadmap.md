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

Fixed on main since 0.10.0 and not released yet: history no longer stores a raw ref id (such as a full
Spotify URI) as a play title (decision 86).

## Next

8. **Automation extras** (deferred from M5a), built in small slices, one PR each (decision 88):
   - 8.1 Run log shows why a run was skipped, viewable in the app.
   - 8.2 Duplicate an automation; test run from the web app and HA.
   - 8.3 Away mode: one setting pauses all automations, plus an HA switch.
   - 8.4 Ungroup when the TV turns on: an all-rooms option for ungroup, and a `restore_grouping` action for TV off.
   - 8.5 Templates gallery ("New from template"), plus an HA presence blueprint and docs recipe. Presence stays in HA.
   - 8.6 Release 0.11.0 and update HA.
   - (The sleep timer as an action already shipped in 0.8.0.)

## Later

- **Import Sonos alarms.** Deferred at the owner's request on 2026-11-25 (decision 88).

8a. **Owner requests (2026-11-25)**
   - Refine the House HA dashboard (not origami).
   - Phone-friendly Apple Music sign-in.
   - App extras and a design refinement.
   - Full API docs, user guides and an HA integration guide, written for developers and AI agents.

9. **M6, party queue**
   - Guest link/QR.
   - Limits per guest.
   - Moderation.
   - A pairing code/QR for adding a phone.

## Known follow-ups

- Media card: it doesn't reload after a websocket reconnect.
- The TS `MediaListItem` type lacks `raw_ref`/`id`/`service`.
- On a real iPhone, check the sheets after the 17pt body change, and the landscape safe-area insets (`docs/backlog.md`).
- Untested on hardware: the aarch64 add-on image.
- Not yet checked: the HA card used by a real non-admin user.
