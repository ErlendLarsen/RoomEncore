# Queue toggle & clear queue — design

**Why:** Home on split/wide wastes width on an always-on queue; no way to clear the queue.

## Behaviour (standalone app, split/wide; House mode unchanged)
- **Home:** queue column hidden by default; the Home pane (now playing, rooms, scenes) spans its width. A queue button in the header shows/hides the queue column. Remembered per device (localStorage).
  - Header order: Search · Queue · Settings. On wide (Search in side nav) Queue sits left of Settings. Needs `margin-left:auto` (header is `space-between`).
- **Library:** Home pane never shown; Library takes its width.
- **Discover, Search, System:** unchanged (Home pane + tab, as now).
- **Spare column:** unchanged on all tabs.
- **Clear queue:** button in `re-queue` (inline column, queue sheet, House sheet) and the HA queue card. Confirms first; calls `clearQueue` (`DELETE /groups/{g}/queue`, exists). Hidden when the queue is empty. Not on the small "Up next" preview.

## Approach
Web-only: app-root state + `.panes` grid variants in layout-styles.ts; button in queue-view.ts and card/queue-card.ts. No server change.

## Docs
User guide note on the toggle and clear button (dashboard-cards guide for the card).
