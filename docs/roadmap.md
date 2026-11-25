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

## Next

8. **Automation extras** (deferred from M5a), built in small slices, one PR each (decision 88):
   - 8.1 Run log shows why a run was skipped, viewable in the app.
   - 8.2 Duplicate an automation; test run from the web app and HA.
   - 8.3 Away mode: one setting pauses all automations, plus an HA switch.
   - 8.4 Ungroup when the TV turns on: an all-rooms option for ungroup, and a `restore_grouping` action for TV off.
   - 8.5a Templates gallery ("New from template") in the web app. Comes after 8.3 and 8.4, since templates use them.
   - 8.5b HA presence blueprint (calls `roomencore.run_automation`) and a docs recipe. Presence stays in HA.
   - 8.6 Release 0.11.0 and update HA.
   - (The sleep timer as an action already shipped in 0.8.0.)

   Status: 8.1 ☑ · 8.2 ☑ · 8.3 ☑ · 8.4 ☑ · 8.5a ☑ · 8.5b ☑ · 8.6 ☑
   Order: 8.1 → 8.2 → 8.3 → 8.4 → 8.5a → 8.5b → 8.6. 8.3 needs 8.1 (an away-mode skip shows as a skip reason).

### Running a slice

One slice per session. Start it with: *"Continue roadmap item 8, slice 8.N. Follow 'Running a slice' in docs/roadmap.md."*

1. **Read little.** Read this section, `.claude/handoff.md`, and only the parts of the code the slice touches (grep, then read line ranges). Check `.superpowers/sdd/<plan>/progress.md` before redoing work.
2. **Branch** `feat/8.N-<name>` off an up-to-date `main`.
3. **Spec:** about one page, at `docs/superpowers/specs/<date>-8N-<name>-design.md`. Add new decisions to the decisions log.
4. **Plan:** 5 tasks at most, at `docs/superpowers/plans/<date>-8N-<name>.md`. If it needs more, split the slice and update this list first.
5. **Build** with subagent-driven development: one sonnet implementer per task, test first, using `FakeBackend`. The main session only writes briefs, reads short reports and keeps the ledger. One opus review at the end.
6. **Verify:** `uv run pytest -q` and `uv run ruff check` in `server/`, the web tests, and the integration tests if HA code changed.
7. **Ship:** open a PR to `main` and ask the owner before merging. Don't release or install on HA until 8.6.
8. **Close out:** tick the slice in the Status line above, then rewrite `.claude/handoff.md` (about 15 lines: what shipped, the PR, the next slice, and anything open). The next session starts from that file.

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
