# Rename Rooms to Speakers

**Why:** a room can hold more than one speaker. "Room" is wrong everywhere it means one Sonos player.

**Goal:** "room" becomes "speaker" across API, state, models, code names, tests, UI copy, HA integration and docs. Only the product name RoomEncore stays.

**Non-goals:** no aliases for the old names, and no change to HA entity IDs, which come from speaker names.

**Approaches:** a single PR with one commit per layer, all released together (picked). Several PRs would break `main` between merges. Old-name aliases were rejected by the user, who will fix their own HA automations.

**Design**
- API: `/rooms/{room_id}/…` becomes `/speakers/{speaker_id}/…`. State `rooms` becomes `speakers`, and `room_id`/`room_ids` become `speaker_id`/`speaker_ids`. HA action fields are renamed the same way.
- Stored scenes and automations: migrate once on server start, with a test that loads an old file.
- HA integration: raise the minimum server version, so an old server shows the existing "server too old" repair.
- Regenerate `docs/api/openapi.json` and update `docs/api.md`, the guides and the spec's wording.
- Bump add-on and integration versions together.

**Builder's call:** the split between a scripted find-and-replace and hand fixes.

**Watch out:** PR #62 (queue toggle) touches web files. Start implementation after it merges.
