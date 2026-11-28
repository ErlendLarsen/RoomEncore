# Speaker selector on the small cards

**Why:** a card is tied to one speaker; switching target needs editing the dashboard.

**Design (approved 2026-11-28)**
- Every small card (now playing, queue, search, playlist, media, party) gets a pill at the top with the shown group's name; it opens the web app's Speakers list. Picking a group switches what the card controls, until the page reloads.
- `entity` / `speaker` config still sets where the card starts.
- No grouping or ungrouping from the cards, and no "Grouped with" note.
- Party card: the pick is where **Start party** starts it; a running party stays put.
- "Clear queue" becomes a rounded glass button like the settings button (web app too).
- No server or integration API change.

**Approaches:** reuse `re-speaker-switcher` with its group button hidden (picked: same look as the web app) vs. a native dropdown (smaller, different look).
