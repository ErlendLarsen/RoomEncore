# 8a.2a House Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The House dashboard's Music page fills the screen, keeps no dead space under the dock, fits any panel width, and runs on RoomEncore entities only.

**Architecture:** A small `measure.ts` helper writes the measured dock and header heights to CSS custom properties on `re-app`. House-mode CSS in `app-root.ts` uses those and switches layout with a container query on the `roomencore-panel` host, not a viewport media query. The House card (`house-dashboard-card.js`, outside this repo) swaps its media entities and is redeployed by the main session.

**Tech Stack:** TypeScript, Lit, vitest + happy-dom (`web/`), vanilla web component in HA (`<ha-config>/pyscript_lib/`).

**Spec:** `docs/superpowers/specs/2026-11-26-8a2a-house-layout-design.md` (decisions 116–119).

## Global Constraints

- Nothing changes outside house mode (`:host([house])`) except the bottom padding of `main`/`.push`, which becomes `calc(var(--dock-h, 0px) + 16px)` everywhere (decision 116).
- No new viewport breakpoints in house mode. Layout switches on the panel's width: `@container (min-width: 700px)` (decision 117).
- Touch targets in house mode stay at least 44px.
- `TV.sound` stays `media_player.living_room` (it has `source_list`; RoomEncore entities don't).
- URL `/house-dashboard` does not change. The sonora view is deleted only after the owner says yes in chat.
- Docs in the same PR (CLAUDE.md rule). Decisions 116–119 go in `docs/decisions-2026-11-24.md`, after 115.
- Commands in `web/`: `npm test`, `npx tsc --noEmit`, `npm run build`. Tests never touch real speakers.
- No release, add-on install or HA RoomEncore update until the owner says so.

## Review Focus

1. The mini-player appears or disappears on a tab change (Home has none): `--dock-h` must follow without a resize of the window (Task 1 `follows the dock when the mini-player mounts`).
2. `position: fixed` dock and rail inside the panel: the container must be the panel host, never `re-app` (the scroll container), or the dock scrolls away with the content (Task 2 `container is the panel host, not re-app`).
3. A long room name ("Living Room + Kitchen + Bathroom") in the header row with the h1 beside it: the row wraps, nothing overlaps (Task 2 `header row wraps`, plus the 320px manual check).
4. Landscape iPhone with side insets (notch left or right): gutters still add `var(--sa-l)`/`var(--sa-r)` on top of the fluid gutter (Task 2 manual check at 844×390).
5. `re-app` removed and re-added (HA view switches): the observers disconnect and reconnect, with no stale ones (Task 1 `disconnects on removal`).

---

### Task 1: Measured dock and header heights

**Files:**
- Create: `web/src/measure.ts`
- Modify: `web/src/app-root.ts` (lifecycle at :162–178 and `updated()` at :363; CSS at :65, :70, :90, :109, :111)
- Test: `web/test/measure.test.ts`

**Interfaces:**
- Produces:
  - `dockClearance(dock: DOMRect | null, viewBottom: number): number` returns `max(0, round(viewBottom - dock.top))`, or 0 when `dock` is null or has height 0.
  - `watchHeight(el: Element, host: HTMLElement, prop: string, read: () => number): () => void` sets `host.style.setProperty(prop, read() + "px")` now, again on each `ResizeObserver` callback for `el` and on `window` `resize`, and returns a function that disconnects both.
  - In `AppRoot`: `--dock-h` (dock clearance against the bottom of `re-app`'s box), and `--head-h` (header's bottom edge, house mode only), on the host.

- [ ] **Step 1: Write the failing tests** in `web/test/measure.test.ts`:
  - `dockClearance`: `(rect top 700 height 140, 844) → 144`; `(null, 844) → 0`; `(rect height 0, 844) → 0`; `(rect top 900, 844) → 0`.
  - `watchHeight`: with `vi.stubGlobal("ResizeObserver", Fake)`, it writes `"120px"` at once, writes the new value when `Fake` fires, and after the returned stop function `Fake.disconnect` was called and a `resize` event changes nothing.
  - `re-app` (house, `storeWith(household())` as in `house.test.ts`): `follows the dock when the mini-player mounts`: on Home the property is set; switching to Search (click the second nav button) re-reads it (the fake observer fires on the new dock size).
  - `disconnects on removal`: removing `re-app` from the document calls `disconnect` on every fake observer it created.
- [ ] **Step 2: Run** `npx vitest run test/measure.test.ts`. Expected: FAIL, `measure.ts` not found.
- [ ] **Step 3: Implement** `measure.ts`. In `AppRoot.updated()`, start watching `.dock` and `header` the first time they exist (the early return in `render()` means they don't exist until the store attaches); stop both in `disconnectedCallback`. Then swap the CSS: `main` and `.push` padding-bottom becomes `calc(var(--dock-h, 0px) + 16px)` in the base rules and in the house rules (drop the 190px, 240px and 170px values and the "about 227px tall" comment). The safe area is already inside the measured value, because the dock's bottom offset includes `--sa-b`.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: all pass, including the existing `house.test.ts` and `app-root.test.ts`.
- [ ] **Step 5: Commit** `feat(web): pad by the measured dock height (decision 116)`.

### Task 2: Flexible house layout and the header row

**Files:**
- Modify: `web/src/card/roomencore-panel.ts:18-34` (the `:host` rule in `STYLES`)
- Modify: `web/src/app-root.ts` (house CSS :84–116, header markup :391–395, h1 at :399)
- Test: `web/test/house.test.ts`, `web/test/card.test.ts` (panel cases, see :91)

**Interfaces:**
- Consumes: `--dock-h`, `--head-h` from Task 1.
- Produces: the panel host is `container-type: inline-size`. House CSS uses `@container (min-width: 700px)` in place of `@media (min-width: 700px)`.

- [ ] **Step 1: Write the failing tests:**
  - `house.test.ts` `puts the tab heading in the header row`: house mode, Search tab: `header h1` has text "Search", and `main > h1` is null.
  - `house.test.ts` `keeps the heading in main outside house mode`: `house = false`, Search tab: `main > h1` exists, `header h1` is null.
  - `house.test.ts` `header row wraps`: the adopted stylesheet text for `:host([house]) header` contains `flex-wrap: wrap`.
  - Panel test `container is the panel host, not re-app`: the panel's `STYLES` `:host` rule contains `container-type: inline-size`, and the `re-app` rule does not.
  - `app-root` styles contain no `@media (min-width: 700px)` and do contain `@container (min-width: 700px)`.
- [ ] **Step 2: Run** `npx vitest run test/house.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement:**
  - Panel: add `container-type: inline-size` to the host. Don't add it to `re-app`: it is the scroll container, and a containing block there makes the fixed dock scroll with the page.
  - `app-root.ts`, house only:
    - Render the h1 inside `<header>` after the pill on Search and Library. Keep no h1 on Home.
    - Header: `display: flex; flex-wrap: wrap; justify-content: flex-start; align-items: center; column-gap: 16px; row-gap: 8px`.
    - The h1 shrinks with `min-width: 0`, and its margin is reset in the row.
  - Fluid values, in the wide `@container` block:
    - gutter left `calc(var(--sa-l) + clamp(20px, 4cqi, 48px))`;
    - right side clears the rail at `calc(var(--sa-r) + 124px)`; the rail is fixed width, so it is not fluid;
    - h1 `font-size: clamp(28px, 1.6cqi + 18px, 40px)`.
    - Phone keeps the base gutters.
  - Pushed pages: `:host([house]) .push { padding-top: var(--head-h, calc(var(--sa-t) + 64px)); }`. Back then sits below the header row's line. The view files' `.back` styles stay.
  - Every 700px value moves from `@media` to `@container`. The landscape-iPhone comment stays.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit` and `npm run build`. Expected: pass. Then check by hand, using the preview servers `server-fake` and `web-dev` from `.claude/launch.json` and the card-dev page:
  - widths 390×844, 844×390, 768×1024, 1024×768 and 1080×810;
  - a slow drag from 320px to 1400px;
  - at each width: Home, Search, Library, and a pushed playlist, with and without the mini-player;
  - expected: one clean switch at a panel width of 700px, no overlap, and the dock stays at the bottom while scrolling.
- [ ] **Step 5: Commit** `feat(web): house layout follows the panel width (decision 117)`.

### Task 3: Full-height Music page on iPhone

**Files:**
- Modify: `web/src/card/roomencore-panel.ts` (host height/background), `web/src/app-root.ts` (`.ambient` and dock in house mode) — at the cause found in Step 1
- Test: `web/test/card.test.ts`

**Interfaces:**
- Consumes: Task 1's `--dock-h` (the dock's bottom offset already carries `--sa-b`).

- [ ] **Step 1: Reproduce** (superpowers:systematic-debugging). In the preview at 390×844, set a 34px bottom inset: override `--sa-b: 34px` on the panel host, and override the host height the way the HA iOS app reports `100dvh`. Screenshot Home. Record which box ends above the bottom edge: the panel host, `re-app`, or `.ambient`. If it doesn't reproduce, write down what you tried and stop, reporting back. Don't guess a fix.
- [ ] **Step 2: Write the failing test** that pins the fix. For example, the panel `:host` height no longer stops short of the safe area, or `.ambient` covers `inset: 0` of the host with the inset only on the dock and content. The assertion names the exact property the fix changes.
- [ ] **Step 3: Implement the fix** at the cause. The background and ambient layer reach the bottom edge; only the content and the dock keep `--sa-b` as padding.
- [ ] **Step 4: Run** `npm test`. Repeat Step 1's screenshot and expect no strip of HA's view background below the dock. Check 1024×768 (iPad, no inset) too and expect no change there.
- [ ] **Step 5: Commit** `fix(web): Music page reaches the bottom edge on iPhone`.

### Task 4: Docs

**Files:**
- Modify: `docs/roadmap.md`
  - Split 8a.2 into a/b/c. 8a.2a is this slice. 8a.2b covers suggestions, an easier EQ with sub (only when the system has one) and surround (music and TV levels), the playlist overview and the search service picker. 8a.2c covers format badges.
  - Add a row to the Feature ideas table: "Switch Spotify between the owner's Developer app and the Sonos-linked account | owner | review later".
- Modify: `docs/decisions-2026-11-24.md`: add a "House dashboard (2026-11-26)" heading with decisions 116–119 in the file's format (what, why, "Undo:"):
  - 116: padding follows the measured dock;
  - 117: container query and fluid sizes, and the h1 in the header row;
  - 118: House card on RoomEncore entities, with TV sound kept on Sonos;
  - 119: Sonora removed and the title renamed, with the URL kept.
- Modify: `docs/guides/dashboard-cards.md` ("The full panel" section): two sentences:
  - house mode pads by the measured dock;
  - it switches to the wide layout when the card is 700px or wider, whatever the screen.

- [ ] **Step 1:** Write the three edits.
- [ ] **Step 2: Run** `npm test` in `web/` and `uv run pytest -q tests/test_docs*.py` in `server/`. Expected: pass (the docs tests guard links and API sections).
- [ ] **Step 3: Commit** `docs: 8a.2a roadmap split, decisions 116–119, house padding note`.

### Task 5: House card on RoomEncore (main session, HA side, gated)

This runs in the main session, not a subagent. It follows the ha-house-rules: call `ha_get_skill_guide` first, back up, and update the notes. It runs after the PR review.

**Files (on HA, not in this repo):**
- Modify: `<ha-config>/pyscript_lib/house-dashboard-card.js`:
  - :16/:21/:24 `media` becomes `media_player.roomencore_living_room`, `_kitchen` and `_bathroom`;
  - :40 `MEDIA` becomes those three;
  - :44 `TV.sound` is unchanged;
  - bump `VERSION`.
- After the owner's explicit yes, also:
  - :868 drop the `music` default `/house-dashboard/sonora`;
  - :1737 drop the "Music · Sonora" option, so the Music entry slides to the Music page;
  - delete the `sonora` view;
  - set the title "House dashboard".
- Update `/config/notes/dashboard.md` and add a line to `/config/notes/CHANGELOG.md`.

- [ ] **Step 1:** Back up as `house-dashboard-card.js.bak-20261126` and export the `house-dashboard` dashboard config.
- [ ] **Step 2:** Swap the entities, bump VERSION, and deploy the full content to inline resource `751f57f9f1bf40ed99d085f6eb85b7be`.
- [ ] **Step 3: Verify** that switching rooms, the now-playing chip, volume and "Play" from a room page all act on `roomencore_*` (check with `ha_get_state`), and that TV sound-source switching still works.
- [ ] **Step 4:** Ask the owner to confirm the sonora deletion. On yes: do the removal and the rename, then reload and check that the More sheet's Music entry opens the Music page.
- [ ] **Step 5:** Update the notes and the changelog line.
