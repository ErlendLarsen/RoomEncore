# Group Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** add a one-tap link/unlink button to each speaker tile on Home.

**Architecture:** a pure function decides what the button does, and the tile renders it and calls the existing actions. There are no server changes.

**Tech stack:** TS/Lit, vitest with happy-dom.

**Spec:** `docs/superpowers/specs/2026-11-27-group-button-design.md`

## Global constraints
- Start after the speakers rename has merged, and use speaker names (`speakers`, `speaker_id`).
- No new API routes.

## Review focus
- Unlinking the lead of a three-speaker group keeps the other two selected (Task 1 test).
- Linking a speaker that is playing in another group keeps the selected group's music (Task 1 test).
- Rapid taps while the state is still the optimistic copy: no duplicate requests, and the button stays disabled until the server state arrives (Task 2 test).
- An offline speaker has no button.

---

### Task 1: Decision function
**Files:** add `tileGroupAction` to `web/src/grouping.ts`, and tests to `web/src/grouping.test.ts`.
**Produces:** `tileGroupAction(selected: Group | null, speakerId: string, s: HouseholdState): { kind: "link"; leadId: string; memberIds: string[] } | { kind: "unlink"; speakerId: string; keepId: string } | null`. Here `keepId` is a remaining member to select afterwards.
- [ ] Write failing tests:
  - a speaker outside the group gives `link`, with `leadId` set to the selected lead and `memberIds` set to the members plus the speaker;
  - a speaker inside a group of two gives `unlink`, with `keepId` set to the other speaker;
  - unlinking the lead of a group of three gives a `keepId` that is one of the other two;
  - a group of one gives `null`;
  - an offline speaker gives `null`.
- [ ] Implement the function and run the web tests. They must pass.
- [ ] Commit `feat(web): tile group action`.

### Task 2: Button on the tile
**Files:** `web/src/views/home-view.ts` (`tile()`), `web/src/actions.ts`, the Home view test, `docs/guides/web-app.md`
**Consumes:** `tileGroupAction` from Task 1, the existing `regroup` and `ungroup`, and the optimistic `regroupPatch`.
- [ ] Write a failing test:
  - the link button calls `regroup(lead, members)`;
  - the unlink button calls `ungroup(id)` and selects the group of `keepId`;
  - the button is disabled while its request is pending.
- [ ] Add `toggleGroup(speakerId)` to `actions.ts` and render the button at the right of `.vol` with the aria labels "Add {name} to group" / "Remove {name} from group".
- [ ] Add a line about the button to `docs/guides/web-app.md`, run the web tests and check it in the preview (link, unlink, a group of two).
- [ ] Commit `feat(web): group button on speaker tiles`.
