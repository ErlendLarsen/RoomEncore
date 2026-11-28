# Room player card (`custom:roomencore-player`)

The House dashboard room player as a seventh small card, in the RoomEncore theme. Approved 2026-11-28.

- Layout: cover, title, artist (" · paused"), "Grouped with …"; previous, play, next, volume slider.
- Volume: this speaker's only, also in a group (the slider then shows its name). Group volume and a per-speaker dropdown were tried and dropped.
- Tap cover or title: the now-playing sheet.
- TV input: "TV sound", no transport. Nothing playing: card stays, with the play button.
- Options as other small cards (`entity`, `speaker`, `entry_id`, `show_selector`).
- Built on the now-playing card (same sheets); view in `web/src/views/room-player.ts`.
