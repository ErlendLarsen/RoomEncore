# Queue toggle & clear queue — Plan

> Use superpowers:subagent-driven-development or superpowers:executing-plans. Checkbox steps.

**Goal:** Home hides the queue column by default (header toggle), Library drops the Home pane, the queue gets a Clear button.
**Architecture:** Web only (Lit). Toggle stored in `appearance.ts` (localStorage). Grid variants in `layout-styles.ts`. Clear lives in `re-queue`, so sheet, inline column, House sheet and HA queue card all get it.
**Spec:** `docs/superpowers/specs/2026-11-27-queue-toggle-design.md`
**Run in `web/`:** `npx vitest run <file>`. Branch `feat/queue-toggle`.

## Global constraints
- House mode and phone layout unchanged. No decisions-list entries. Docs in the same PR.
- New header button needs `margin-left: auto` (header is `space-between`); assert computed style, not DOM order.

## Review focus
- Clear on empty queue: button hidden (test in Task 1).
- Confirm cancelled: no API call (Task 1).
- localStorage throws (private mode): toggle still works in memory, default hidden (Task 2).
- Switching tabs Library → Home keeps the toggle state (Task 2).
- Spare column on + queue hidden: two columns, no empty gap (Task 2).

---

### Task 1: Clear queue
**Files:** `src/actions.ts`, `src/views/queue-view.ts`, `test/queue-view.test.ts`
**Produces:** `Actions.clearQueue(g: string): Promise<void>` → `api.clearQueue(g)` via `queueEdit` (marker → null/0).
- [ ] Tests: button `[data-clear]` (label "Clear queue") rendered when total > 0, absent when 0; click with `confirm` → true calls `actions.clearQueue(group.id)` then `model.reload()`; with `confirm` → false, no call. Inline and sheet both show it.
- [ ] Run, see fail. Implement: button in `.head` before the close button; `confirm("Clear the queue? This can't be undone.")`.
- [ ] Run tests pass; `npm run lint` if present. Commit `feat(web): clear queue button`.

### Task 2: Queue toggle + Library full width
**Files:** `src/appearance.ts` (add `queue: boolean`, default `false`), `src/app-root.ts` (~563–585), `src/layout-styles.ts` (19–26), `test/app-root.test.ts`
**Consumes:** `loadAppearance()/saveAppearance({ queue })`.
- [ ] Tests (split and wide, not house):
  - Home default: `.panes[data-solo]`, no `re-queue[inline]`, side pane present.
  - Header `[data-queue-toggle]` (aria-label "Show queue", `aria-pressed`) on Home only; sits after Search button on split, before Settings on all; computed `margin-left` is `auto` on the first of the right-hand buttons.
  - Click → inline `re-queue` shown, `data-solo` gone, `saveAppearance` stores `queue: true`; reload restores it.
  - Library tab: no `.pane.side`, `.panes[data-solo]`. Discover tab: side pane present (unchanged).
  - localStorage throwing: default hidden, toggle still flips.
- [ ] Run, see fail.
- [ ] Implement. CSS: `.panes[data-solo] { grid-template-columns: minmax(0,1fr); }`, `.panes[data-solo][data-spare] { grid-template-columns: minmax(0,12fr) minmax(280px,4fr); }`. Home solo = side pane only; Library solo = main pane only.
- [ ] Tests pass. Check in preview (`ROOMENCORE_FAKE=1` server + web dev) at 1100 and 1400px; screenshot. Commit `feat(web): queue toggle on Home, full-width Library`.

### Task 3: Docs
**Files:** `docs/guides/web-app.md`, `docs/guides/dashboard-cards.md`
- [ ] web-app.md: one short paragraph on the queue toggle, full-width Library, Clear queue (confirms, can't undo). dashboard-cards.md: queue card has Clear queue.
- [ ] Commit `docs: queue toggle and clear queue`.
