# 8a.2b House music features: plan

Design: `docs/superpowers/specs/2026-11-26-8a2b-house-music-design.md`. Each task is test first. The four checks run
at the end.

1. **Server EQ: sub and surround.**
   - Add `Room.sub_gain`, `Room.surround_tv` and `Room.surround_music`. `None` means the room doesn't have it.
   - Add `check_ht` to `sonos/sound.py`, which checks the range -15 to 15.
   - `FakeBackend` gets presence flags through `set_home_theatre`, and `set_room_eq` handles the new fields.
   - The SoCo backend reads and sets the new fields.
   - The `Eq` body gets the new fields. Sending one the room doesn't have returns 400.
   - Tests: the fake backend and the REST route.
   - Docs: the room table and the EQ section in `docs/api.md`. Regenerate the OpenAPI spec.
2. **Web EQ.**
   - Update the client's `Room` and `setRoomEq` types.
   - `re-eq-controls` draws the sub and surround sliders when their values aren't `null`.
   - `re-volume-panel` passes the values through, and Reset sets them to 0.
   - Tests in `volume-panel.test.ts`.
3. **Suggestions on the Music page.**
   - `re-house-home` renders `shelves` with `re-shelf`, below the grid.
   - app-root passes `.shelves` and listens for `@toast`.
   - Tests in `house.test.ts`.
4. **Search service picker.**
   - `SearchModel` gains `provider`, `setProvider` and `services`. The services come from `providers()`.
   - `re-search` shows a chip row for them.
   - Tests in `search.test.ts`.
5. **Playlist overview and wrap-up.**
   - `re-library` gets a `house` property, which turns the Sonos playlists into a grid. app-root passes `?house`.
   - Tests in `library.test.ts`.
   - Docs: the web docs page, the roadmap, decisions 120 to 123, and the "8a.2b" section of the away-decisions log.
   - Run all the checks.
