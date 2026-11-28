# Card speaker selector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Every small HA card can switch which speaker/group it controls; "Clear queue" becomes a glass button.

**Architecture:** The selector lives once in `RoomEncoreCardBase.paint()` and reuses `re-speaker-switcher`. A pick overrides the config until reload.

**Tech Stack:** Lit, Vitest + happy-dom.

**Spec:** `docs/superpowers/specs/2026-11-28-card-speaker-selector-design.md`

## Global Constraints
- No grouping/ungrouping from cards; no "Grouped with" note; no server or integration API change.
- A pick is in memory only (lost on reload). Docs change in the same PR.
- Run in `web/`: `npm test`, `npm run typecheck`.

## Review Focus
1. Grouping changes elsewhere after a pick: the card follows the picked speaker into its new group.
2. Picked speaker disappears: the card falls back to its configured target.
3. Configured speaker not found: the pill still shows, so another can be picked.
4. Switching with the queue or a music detail open: shows/plays the new group, not the old one.
5. Native `select` events (text selection in search) must not switch speaker.

### Task 1: Selector in the base card
**Files:** Modify `web/src/card/base-card.ts`, `web/src/views/speaker-switcher.ts`, `web/src/card/now-playing-card.ts`, `web/src/card/party-card.ts`; Test `web/test/base-card.test.ts`, `web/test/party-card.test.ts`

**Interfaces:**
- `SpeakerSwitcher.noGroup: boolean` (default false) hides the "Group speakers" button.
- `RoomEncoreCardBase`: private `picked: string | null` is a **speaker id** (the picked group's `coordinator_id`), so it survives regrouping. While that speaker exists, `group` is its group and `speakerId` returns it. `setConfig` clears it.
- Pill: `<button class="pick-speaker" aria-label="Choose speaker">` with `group.name` (or "Choose speaker" if none) and the `chevronDown` icon, styled glass, 999px radius, 36px high. Rendered above the content whenever state is loaded and has groups. Sheet gets `groups` sorted by name, `selected=group.id`, `noGroup`; `select`/`close` listeners sit on the element itself and stop propagation.

- [ ] Failing tests: pill shows the configured group's name; selecting another group changes `card.group`; no `.grp` button in the sheet; pick follows the speaker after a regroup; removed speaker falls back to config; not-found config still shows the pill; party **Start party** sends the picked group's id.
- [ ] Run `npm test -- base-card party-card`: FAIL.
- [ ] Implement. Now-playing's "Nothing playing in" uses the picked group's name. Party start uses `this.group.id` instead of the first group in state.
- [ ] Check search card's pushed detail and the queue holder get the new group (existing `.group` bindings; add a test only if one needs code).
- [ ] Run tests and typecheck: PASS.

### Task 2: Clear queue button
**Files:** Modify `web/src/views/queue-view.ts`; Test `web/test/queue-view.test.ts`
- [ ] Failing test: `[data-clear]` has class `glass`.
- [ ] Add the class; CSS `[data-clear] { min-height: 36px; padding: 0 var(--s4); border-radius: 999px; font-size: 13px; }` (matches `.gear` in `app-root.ts`).
- [ ] `npm test -- queue-view`: PASS.

### Task 3: Docs and visual check
**Files:** Modify `docs/guides/dashboard-cards.md`, `docs/integration.md`, `addon/roomencore/CHANGELOG.md` (new Unreleased section)
- [ ] One table listing all seven cards (panel, now playing, queue, search, playlist, media, party); describe the selector; update the party start speaker and the "do not ... group speakers" troubleshooting line.
- [ ] `npm test && npm run typecheck && npm run build`: PASS.
- [ ] Screenshot `web/card-dev.html` (fake server) with each card: pill and button look right, sheet opens inside the dashboard.
- [ ] `trail check`.
