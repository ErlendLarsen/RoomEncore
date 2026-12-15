# Manage playlists in the app

## Why
You should be able to manage playlists here as you would in the service's own app: create, rename, delete, and add, remove and reorder songs.

## Today
- Server: create, add, remove, reorder, rename and delete already exist (`/music/...` routes, `PlaylistEditor`). The client has `renamePlaylist` and `deletePlaylist`.
- Web: Edit mode on an opened playlist removes and reorders; the add sheet adds and creates. No screen renames or deletes, and the Library has no "New playlist".
- Spotify linked only through Sonos can't be listed or edited (search-only). Its songs go to Sonos playlists.

## Goals
- **Edit mode** on an editable playlist gets a name field at the top and **Delete playlist** at the bottom (with a confirm).
- **"…" menu on a playlist row** (Library, Home shelves, Search) gets **Rename** and **Delete**, for editable playlists only. Rename opens a small name sheet; Delete confirms.
- **New playlist** button in the Library's Playlists chip, for each service that can edit (Sonos, Spotify with the developer app, Apple Music when signed in). Asks for a name, creates it, opens it.
- A playlist that can't be edited has no Edit button and says why in one line (for example "Spotify linked through Sonos can't be edited here").
- Edit mode on Spotify tells you removing a song removes every copy of it.

## Not in this work
Sorting or searching inside a playlist, cover images, collaborative playlists, moving songs between playlists, HA actions and cards (the HA services already exist), Sonos-linked Spotify editing.

## Approaches (picked: C, 2026-12-15)
- A. Rename and delete inside Edit mode only, plus New playlist.
- B. Row "…" actions only.
- **C. Both.** Housekeeping from the list, full editing inside the playlist. Same server calls; the extra cost is one menu.

## Behaviour
- Only providers with `PLAYLIST_EDIT` and items marked `editable` show the controls. Hidden, not greyed out.
- Rename and create trim the name; an empty name is refused. After rename the lists and open page show the new name.
- Delete removes it from lists and closes an open page. Spotify "delete" means unfollow; the confirm text says so. Sonos and Apple delete for real.
- Errors toast "Couldn't rename / delete / create" and change nothing. A playlist changed elsewhere meanwhile shows the existing "changed" message.
- Recently-used playlists in the add sheet drop a deleted playlist.

## Build
One PR, 5 tasks at most: (1) rename sheet + row menu items, (2) Edit mode name + delete, (3) New playlist in Library, (4) not-editable reason + Spotify duplicate note, (5) docs (`docs/guides/web-app.md`, `docs/api.md` if shapes change) and a real-speaker check of Sonos rename/delete, muted.

Constraints: tests use `FakeBackend`/fake providers; docs change in the same PR.

## Left to the builder
Sheet layout (follow the add sheet), exact copy, how lists refresh after a change.
