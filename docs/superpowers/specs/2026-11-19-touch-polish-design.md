# Phase 1: touch and layout polish (card + web app)

Approved by the owner 2026-11-19. Short design; the parent spec is `docs/specs/2026-11-17-roomencore-design.md`.

## Why
the owner uses the card on the House dashboard (iPad kiosk 1024×768, iPhone) and the web app. Volume, swipes and the
queue don't behave well on touch, and the layout has gaps. Everything here is client-only: no server or API change.

## Goals
- **Volume control (shared, card + web app):** a drag changes volume by how far the finger moves, from the current
  value; a touch alone changes nothing (no jump to the touch point). Live: sends while dragging (throttled, about 6/s,
  plus a final send on release). Server echoes are ignored while dragging. Keyboard (arrows) and `role=slider` with
  aria values. Used by the speaker rows, "All", the mini player and the web app's volume panel.
- **Gestures inside the House card:** the card sits in the House card's horizontal scroll strip, so horizontal drags on
  controls must not start that scroll: `touch-action: pan-y` (or `none` for the volume) on volume rows, queue rows and
  the cover. Swiping elsewhere still moves between House and Music.
- **Stage:** swipe the cover left = next, right = previous, with a short slide. Controls: shuffle · prev · play · next ·
  repeat (existing `setPlayMode`).
- **Mini player (Search/Library tabs):** sits just above the rail, aligned with the content edges. Row 1: art, title,
  artist, prev/play/next, queue button. Row 2: thin group volume (the same control).
- **Queue sheet:** drag down on the sheet head to close. While any sheet is open the card fires
  `roomencore-sheet` (`detail: { open: boolean }`, bubbles, composed); the House card hides its Home pill meanwhile.
  Row swipes work (reproduce first, then fix).
- **Layout:** iPad rail centred vertically (House rail's size and right edge kept). iPhone: the Music page fills the
  screen (House card drops the `.music` safe-area padding; the card handles safe areas with its background running to
  the edges); the Speakers panel no longer overflows at phone width. No visible scrollbars in House mode.

## Non-goals (later phases)
Quality / Atmos badges, TV/HDMI and line-in inputs, suggestions and music home, scenes on the rail.

## Approaches
- **Volume:** (a) keep `<input type=range>` and fight its tap-to-jump; (b) one small custom pointer-driven slider
  element. Picked (b): native ranges always jump on touch in WebKit, and one element serves every place.
- **Home pill overlap:** (a) move the sheet's close arrow; (b) the card announces open sheets and the House card hides
  its pill. Picked (b): the sheet keeps its natural layout and the pill is the House card's own.

## Release
Integration 0.4.3 plus a House card update (backup first, per `deploy.md`).
