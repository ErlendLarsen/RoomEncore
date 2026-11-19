# Touch and Layout Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the card and web app work well on touch (relative live volume, cover swipe, queue drag-to-close), add shuffle/repeat to the stage, redo the mini player, and fix the iPad/iPhone layout gaps.

**Architecture:** Client-only (Lit, `web/`). One new element `re-volume` replaces every volume `<input type=range>`. Gesture helpers live in `web/src/swipe.ts`. The House card (HA file, not in this repo) gets a small patch at release.

**Tech Stack:** Lit 3, TypeScript, Vitest + happy-dom (`web/test/`), Vite build of the card.

**Spec:** `docs/superpowers/specs/2026-11-19-touch-polish-design.md` (parent: `docs/specs/2026-11-17-roomencore-design.md`)

## Global Constraints
- No server or API changes. Volumes 0–100. Tests use fakes, never real speakers.
- Volume sends go through the existing `actions.setRoomVolume` / `setGroupVolume` (already throttled at 150 ms, last value always sent).
- House mode only where stated (`:host([house])`); the web app keeps its own look but gets the same controls.
- Commands (in `web/`): `npx vitest run`, `npx tsc --noEmit -p .`. Card build: `npm run build:card` (check `package.json` for the exact script name).

## Review Focus
- A tap on a volume row (no movement) must not change volume — test in Task 1.
- A server state update arriving mid-drag must not move the slider — test in Task 1.
- A vertical scroll that starts on a volume row or the cover must still scroll the page (`touch-action` choice) — manual check on iPad in Task 7.
- Cover swipe must not fire on a tap (tap still opens now playing) — test in Task 3.
- Drag-down on the queue head must not fire on a short drag (< 80 px, slow) — test in Task 5.

---

### Task 1: `re-volume` element

**Files:** Create `web/src/views/volume.ts`, `web/test/volume.test.ts`

**Interfaces — Produces:** `<re-volume .value=${n} label="Volume for X" ?disabled=${b}>` firing `volume` (`CustomEvent<number>`, bubbles, composed) on every changed value while dragging and on keys. CSS: fills its box; the filled part uses `--fill` (default `rgb(255 255 255 / .16)`), width from internal `--pct`. Exposes `part="fill"`.

- [ ] Tests (pointer events dispatched on the element; mock `getBoundingClientRect` width 200):
  - `tap does nothing`: value 30, pointerdown x=150 → pointerup x=150 → no `volume` event.
  - `drag is relative`: value 30, down x=10, move x=110 → last event 80.
  - `clamps`: value 90, down x=0, move x=200 → 100; value 5, move −200 → 0.
  - `ignores value prop while dragging`: down, move (→ 50), set `.value = 20`, rendered aria-valuenow stays 50; after pointerup, setting `.value = 20` shows 20.
  - `keys`: ArrowRight +2, ArrowLeft −2, PageUp +10, Home 0, End 100.
  - `role=slider` with `aria-valuemin=0 aria-valuemax=100 aria-valuenow aria-label`; `disabled` → no events, `aria-disabled=true`.
- [ ] Run, expect FAIL. Implement: pointerdown records `x0`, `v0`, `setPointerCapture`; move computes `round(v0 + (x - x0) / width * 100)` clamped, emits only when it changes; `touch-action: none`; `tabindex=0`.
- [ ] Run, expect PASS. Commit `feat(web): relative-drag volume element`.

### Task 2: Use `re-volume` everywhere

**Files:** Modify `web/src/views/house-home.ts`, `web/src/views/volume-panel.ts`; tests `web/test/house.test.ts`, existing volume-panel tests.

- [ ] Tests: house speaker row renders `re-volume` with label `Volume for <room>`; its `volume` event calls `actions.setRoomVolume(id, v)`; "All" calls `setGroupVolume`. Volume panel same.
- [ ] Replace the `<input type=range>`s. Speaker row: `re-volume` absolutely fills `.spk` (z-index 0), `--fill` warm when in the shown group (keep current colours). Remove the now-unused range CSS. The link button keeps working (it sits above, z-index 1).
- [ ] Tests pass, typecheck clean. Commit.

### Task 3: Cover swipe + shuffle/repeat on the stage

**Files:** Modify `web/src/swipe.ts`, `web/src/views/house-home.ts`, `web/src/views/now-playing.ts`; tests `web/test/house.test.ts`, `web/test/now-playing.test.ts`.

**Interfaces — Produces:** `swipeHandlers(on: (s: Swipe) => void)` in `swipe.ts`, returning `{ down, move, up }` pointer handlers that use `classifySwipe`, plus a `swiped` flag so the following click is swallowed.

- [ ] Tests: on the stage cover, a left swipe (dx −120, 100 ms) calls `actions.next(g)`, right calls `previous`; a tap calls neither (house: tap on title still emits `expand`). Stage shows Shuffle (`aria-pressed`) and Repeat buttons calling `toggleShuffle` / `cycleRepeat`. Same cover swipe on now-playing.
- [ ] Implement: cover gets `touch-action: pan-y` and a 180 ms slide-out/in (`transform`, reduced-motion: none). Controls row order: shuffle · prev · play · next · repeat, `.mode` buttons 44 px, pressed = `--fg`.
- [ ] Tests pass. Commit.

### Task 4: Mini player

**Files:** Modify `web/src/views/mini-player.ts`, `web/src/app-root.ts`; test `web/test/mini-player.test.ts`.

- [ ] Tests: renders title/artist, prev/play/next buttons calling `previous`/`togglePlay`/`next`; a "Queue" button emits `queue` (bubbles, composed); a `re-volume` labelled `Volume for <group>` calling `setGroupVolume`; tapping the text area emits `expand`. Buttons don't emit `expand` (no nested buttons: the outer element is a `div`, the text area is the `expand` button).
- [ ] Implement two rows (row 2 = 28 px volume strip with the volume number). App-root: `@queue` opens the queue sheet. House mode: the dock sits above the rail on phone; on iPad (≥700px) it spans `left:48px; right:124px` with 16 px bottom margin plus safe area.
- [ ] Tests pass. Commit.

### Task 5: Queue drag-to-close and sheet event

**Files:** Modify `web/src/views/queue-view.ts`, `web/src/app-root.ts`; tests `web/test/queue.test.ts`, `web/test/app-root.test.ts`.

**Interfaces — Produces:** app-root dispatches `roomencore-sheet` (`CustomEvent<{ open: boolean }>`, bubbles, composed) whenever "any sheet or layer open" changes (the existing `over` value).

- [ ] Tests: on the queue `.head`, pointer drag dy +120 → `close` emitted; dy +40 over 400 ms → not; flick dy +50 in 120 ms → closes. App-root: opening the queue fires `roomencore-sheet` `{open:true}`, closing `{open:false}`, once each.
- [ ] Implement: head `touch-action: none`, panel follows the finger (`translateY`, no transition while dragging), snaps back if not closing.
- [ ] Reproduce the row-swipe problem in the House card (dev harness inside a horizontal scroll-snap wrapper, touch emulation). Fix the cause found (expected: horizontal pan captured by the parent strip; rows already have `pan-y`, so check the panel/list and `setPointerCapture`). Add a test for the cause if it is testable in happy-dom.
- [ ] Tests pass. Commit.

### Task 6: House layout

**Files:** Modify `web/src/app-root.ts`, `web/src/views/house-home.ts`; test `web/test/house.test.ts` (structure only).

- [ ] iPad (≥700px): rail `top: 50%; transform: translateY(-50%)`, keep `right: 30px`, 62 px circles, 13 px labels.
- [ ] No scrollbars in House mode: `scrollbar-width: none` and `::-webkit-scrollbar { display: none }` on every scroller the card owns (main, sheets' lists).
- [ ] iPhone: header `padding-top: calc(env(safe-area-inset-top) + 12px)`; dock bottom uses `env(safe-area-inset-bottom)`; background (`--bg` + glow) covers the full card height.
- [ ] Phone overflow: `.grid > *, .side { min-width: 0 }` so the Speakers panel stays inside 16 px gutters at 375 px.
- [ ] Check in the dev harness at 1024×768 and 375×812. Tests pass. Commit.

### Task 7: Release 0.4.3 + House card patch

**Files:** `custom_components/roomencore/manifest.json` (0.4.3), `integration-tests/tests/test_frontend.py` (`?v=0.4.3`). HA: `<ha-config>/pyscript_lib/house-dashboard-card.js`.

- [ ] Bump version, run web tests, typecheck, integration test. Commit `chore: integration 0.4.3`. PR, merge, tag `v0.4.3`, wait for `roomencore.zip`, install to `<ha-config>/custom_components/roomencore`, restart HA.
- [ ] House card (backup `house-dashboard-card.js.bak-20261119-2` first): VERSION `2026-11-19-2`; remove `:host(.phone) .music{padding:...}`; listen for `roomencore-sheet` on the `.music` column and toggle `.mback` hidden; publish with `pyscript.kitchen_publish_card` (resource 751f57f9f1bf40ed99d085f6eb85b7be).
- [ ] Verify live in HA at 1024×768 and 375×812 (console shows the new VERSION, `?v=0.4.3`). Ask Erlend to try volume drag, cover swipe, queue drag and row swipes on the iPad and iPhone.
- [ ] Notes: `new-dashboard/deploy.md` version line, `infra.md` 0.4.3, `CHANGELOG.md` lines.
