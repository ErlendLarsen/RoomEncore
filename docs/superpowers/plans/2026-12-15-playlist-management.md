# Manage playlists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename, delete and create playlists in the web app, from the Library and from Edit mode.

**Architecture:** Web only; the server routes and client calls (`renamePlaylist`, `deletePlaylist`, `createMusicPlaylist`) exist. One new sheet element (`re-playlist-manage-sheet`) serves create, rename and delete-confirm and is owned by `app-root`, like `re-playlist-sheet`. The row "…" menu gets two rows; Edit mode gets a name field and a delete button. After any change `app-root` bumps the Library's existing `rev`.

**Tech Stack:** Lit, TypeScript, vitest (happy-dom), `@roomencore/client`.

**Spec:** `docs/superpowers/specs/2026-12-15-playlist-management-design.md`

## Global Constraints

- Controls show only for providers with `playlist_edit` and items with `editable: true`; hidden, not greyed out.
- Names are trimmed; an empty name is refused.
- Spotify "delete" means unfollow, and its confirm text says so. Sonos and Apple delete for real.
- Errors toast "Couldn't rename", "Couldn't delete", "Couldn't create" and change nothing.
- Tests use fake APIs only. Docs change in the same PR (`docs/guides/web-app.md`).
- Run web tests from `web/`: `npx vitest run test/<file>`; typecheck: `npm run typecheck` in `web/`. No new numbered decisions anywhere.

## Review Focus

- Name of only spaces: refused, no API call.
- Deleting the playlist that is open (pushed page): the page closes (Back), no stale view.
- Renaming/deleting a Sonos playlist from the "All" tab, whose rows are `MediaItem`s with no `ref`: the ref is `sonos:playlist:<id>`.
- A deleted playlist still in the "Recent" list of the add sheet: dropped.
- Rename in Edit mode plus removals plus Cancel: nothing is sent until Done.

## Files

- Create `web/src/views/playlist-manage-sheet.ts`, `web/test/playlist-manage-sheet.test.ts`, `web/test/playlist-manage.test.ts`
- Modify `web/src/recent-playlists.ts`, `web/src/views/item-menu.ts`, `web/src/app-root.ts`, `web/src/views/music-detail-view.ts`, `web/src/views/library-view.ts`, `docs/guides/web-app.md`, `docs/roadmap.md`

---

### Task 1: The manage sheet and forgetting a playlist

**Files:** Create `web/src/views/playlist-manage-sheet.ts`, `web/test/playlist-manage-sheet.test.ts`; modify `web/src/recent-playlists.ts`, `web/test/recent-playlists.test.ts`.

**Interfaces:**
- Produces: `forgetPlaylist(ref: string): void` in `recent-playlists.ts`.
- Produces: element `<re-playlist-manage-sheet>`, properties `open: boolean`, `mode: "create" | "rename" | "delete"`, `heading: string`, `value: string` (initial name), `message: string` (delete text). Fires `submit` (detail: trimmed name for create/rename, `""` for delete) and `close`. Follow `re-playlist-sheet` for chrome (`sheet`/`scrim`/`panel glass`, Escape closes, focus the input on open).

- [ ] **Step 1: Failing tests.** `forgetPlaylist` removes one ref from `recentPlaylists()` and keeps the others. Sheet: `create` mode with input "  Road trip " submits detail `"Road trip"`; input "   " fires no `submit`; `rename` mode starts with `value` in the input; `delete` mode shows `message`, has no input, and its confirm button fires `submit` with `""`; Escape and the scrim fire `close`.
- [ ] **Step 2: Run** `npx vitest run test/playlist-manage-sheet.test.ts test/recent-playlists.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** both. Confirm button labels: "Create", "Save", "Delete" (the delete button reads "Delete" and is the primary style).
- [ ] **Step 4: Run** the same command. Expect PASS. Then `npm run typecheck`.
- [ ] **Step 5: Commit** `feat: playlist manage sheet`.

### Task 2: Rename and Delete in a playlist row's "…" menu

**Files:** Modify `web/src/views/item-menu.ts`, `web/src/app-root.ts`; create `web/test/playlist-manage.test.ts`.

**Interfaces:**
- Consumes: Task 1's sheet and `forgetPlaylist`; `ApiClient.renamePlaylist(ref, name)`, `deletePlaylist(ref)`, `providers()`.
- Produces: `MenuChoice` gains `"rename" | "delete"`; `ItemMenu` renders them as "Rename" (icon `edit` if it exists in `icons.ts`, else `plus`) and "Delete" rows, after the existing rows. New exported `playlistChoices(item: MusicItem | MediaItem, caps: string[]): MenuChoice[]` in `item-menu.ts`: `["rename","delete"]` for a `MusicItem` with `kind === "playlist"`, `editable` and `caps.includes("playlist_edit")`; `["rename","delete"]` for a `MediaItem` with `kind === "playlist"` (a Sonos playlist); otherwise `[]`. New helper `playlistRef(item): string` (the `ref`, or `sonos:playlist:${id}` for a `MediaItem`).

- [ ] **Step 1: Failing tests** in `playlist-manage.test.ts` for `playlistChoices` (editable Spotify playlist with caps → both; same without `playlist_edit` → none; non-editable → none; Sonos `MediaItem` playlist → both; a track → none) and for `playlistRef`. Then `app-root` behaviour with a fake api: choosing Rename opens the sheet in `rename` mode with the title as `value`, submitting " Mix 2 " calls `renamePlaylist(ref, "Mix 2")` and toasts "Renamed"; choosing Delete opens `delete` mode, submit calls `deletePlaylist(ref)`, toasts "Deleted", calls `forgetPlaylist`, and when the pushed page shows that ref the view goes back; a rejected call toasts "Couldn't rename" / "Couldn't delete" and leaves the page. Follow how `test/app-root.test.ts` builds the root.
- [ ] **Step 2: Run** `npx vitest run test/playlist-manage.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** In `app-root.ts`: append `playlistChoices` to the choices in `onMore` and `onMusicMore`; handle `rename`/`delete` in `onChoose`; own one `re-playlist-manage-sheet` (state: `manage: { mode, ref, heading, value, message } | null`); on success bump the `rev` passed to `re-library`. The delete message: "Delete \"<title>\"? This can't be undone." and for provider `spotify`: "Remove \"<title>\" from your Spotify library? Others who follow it keep it."
- [ ] **Step 4: Run** the test and `npx vitest run` for the whole web suite; `npm run typecheck`. Expect PASS.
- [ ] **Step 5: Commit** `feat: rename and delete playlists from the row menu`.

### Task 3: Edit mode renames and deletes; reasons and Spotify note

**Files:** Modify `web/src/views/music-detail-view.ts`, `web/test/playlist-edit.test.ts` (it already tests this view).

**Interfaces:**
- Consumes: `ApiClient.renamePlaylist`, `deletePlaylist`, `forgetPlaylist`.
- Produces: the view's `Api` type adds `"renamePlaylist" | "deletePlaylist"`; it fires `playlist-changed` (bubbles, composed; detail `{ ref: string; deleted: boolean }`) after a rename or delete. `app-root` listens: bumps `rev`, and on `deleted` goes back.

- [ ] **Step 1: Failing tests.** In Edit mode there is a name input holding the title; changing it and pressing Done calls `renamePlaylist(ref, newName)` once, with the removals/reorder as before; Cancel sends nothing; an empty or spaces-only name disables Done. A "Delete playlist" button asks "Delete this playlist?" inline with Delete / Keep; Keep sends nothing; Delete calls `deletePlaylist(ref)`, fires `playlist-changed` with `deleted: true` and `back`. A failed rename toasts "Couldn't rename" and stays in Edit mode. A non-editable playlist shows no Edit button and the line "You can't edit this playlist." A `spotify` playlist in Edit mode shows "Removing a song removes every copy of it."
- [ ] **Step 2: Run** `npx vitest run test/playlist-edit.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Rename goes first in `save()`, before removals; the confirm text for `spotify` is the Spotify delete message from Task 2 (export a shared `deleteMessage(title, provider)` from `playlist-manage-sheet.ts` and use it in both places).
- [ ] **Step 4: Run** the test, the whole web suite, and typecheck. Expect PASS.
- [ ] **Step 5: Commit** `feat: rename and delete inside playlist Edit mode`.

### Task 4: New playlist in the Library

**Files:** Modify `web/src/views/library-view.ts`, `web/src/app-root.ts`, `web/test/library.test.ts`.

**Interfaces:**
- Consumes: Task 1's sheet (create mode).
- Produces: `re-library` fires `new-playlist` (detail `{ provider: string }`). `app-root` opens the sheet in create mode, calls `createMusicPlaylist(provider, name)`, bumps `rev`, toasts "Created", then pushes the returned item as the music detail page so the user can add songs; failure toasts "Couldn't create".

- [ ] **Step 1: Failing tests.** In the All tab with the Playlists chip a "New playlist" button fires `new-playlist` with `provider: "sonos"`; with the Favourites chip it is absent. On a provider tab (Playlists kind) it shows only when that provider's `capabilities` include `playlist_edit`, with that provider's id; a provider without it (Spotify linked through Sonos) shows no button and the line "Spotify linked through Sonos can't be edited here." under the chips (other providers without the capability show no line). In `playlist-manage.test.ts`: `app-root` create flow calls `createMusicPlaylist("sonos", "Road trip")` and opens the result; a failure toasts.
- [ ] **Step 2: Run** `npx vitest run test/library.test.ts test/playlist-manage.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** in the two files. The button reuses the add sheet's "New playlist" look (`plus` icon, `.go` style).
- [ ] **Step 4: Run** the tests, the whole web suite, typecheck. Expect PASS.
- [ ] **Step 5: Commit** `feat: New playlist in the Library`.

### Task 5: Docs, roadmap and the real check

**Files:** Modify `docs/guides/web-app.md`, `docs/roadmap.md`.

- [ ] **Step 1: Docs.** In `docs/guides/web-app.md` Library section (and near the Edit mode text around line 65): New playlist, Rename and Delete from **…**, Rename and Delete in Edit mode, the Spotify delete wording, the "can't be edited" lines, and the Spotify duplicates note. Short; no new API shapes (`docs/api.md` unchanged).
- [ ] **Step 2: Roadmap.** Move this slice to Done (release number left blank until release). Add under Later: "**Full Spotify integration.** Spotify linked only through Sonos is search-only: its playlists can't be listed, opened or edited, and its songs go to Sonos playlists. Work out a way to integrate fully (own developer app as the default, or another route), so playlists, library and editing behave as in Spotify's app."
- [ ] **Step 3: Verify.** `npm test` and `npm run typecheck` from the repo root; `uv run pytest -q` and `uv run ruff check` in `server/` (nothing server-side changed, so they should still pass).
- [ ] **Step 4: Real check, muted.** On a real speaker: create, rename and delete a Sonos playlist from the app, and confirm the Sonos app shows the same. Report what happened; do not mark done if untested.
- [ ] **Step 5: Commit** `docs: managing playlists`; then open a PR to `main` and ask the owner before merging.
