# 8a.3c Spotify in Search/Library: design

Roadmap 8a.3 (iii). Owner away; calls made under the standing approval and logged in
`docs/superpowers/away-decisions-2026-11-26.md`.

## Intent

The Library shows a tab per connected provider with `LIBRARY` and at least one library kind. Spotify has two
backends behind one `spotify` slot (`SpotifySlot` in `music/wiring.py`):

| Backend | How the user connects | Capabilities before | Library before |
|---|---|---|---|
| `spotify_web` (`SpotifyWebProvider`) | Their own Spotify developer app (PKCE) | search, library, playlist_edit, save, recent | playlists, albums, tracks |
| Sonos link (`SmapiProvider` over `SmapiService`) | The Sonos-hosted link page, no developer app | search | none |

The slot already prefers the web sign-in whenever it is connected, so a web-signed-in Spotify already has a
Library tab. A household with only the Sonos link (the common case, and the owner's) gets no tab, because
`SmapiProvider` has only `SEARCH` and the slot hides `library_kinds` for it.

Search already works both ways (`search_all` picks every provider with `SEARCH`).

## Can SMAPI browse the library?

Yes. SoCo's `MusicService.get_metadata(item, index, count)` is the SMAPI `getMetadata` browse, starting at
`root`. M0 recorded "search and browse" through the Sonos link, and the M3 design's capability table already
promised "library (whatever SMAPI browse exposes)". What SoCo gives back is a `SearchResult` of
`MusicServiceItem`s, each with `metadata["id"]`, `metadata["title"]` and `metadata["item_type"]`
(`container`, `collection`, `playlist`, `album`, `track`, ...). `total` is dropped by SoCo, so paging is
"a full page means there may be more".

The container ids and titles under `root` are the service's own, not documented, and may be localised. So the
library containers are **discovered by matching**, not hard-coded:

1. Browse `root`. If a child looks like the library ("Your Library", "Library", "My Music", or an id with
   `library`/`mymusic`), browse it too.
2. In those children (library children win over root children), match each library kind by title or id:
   - `playlists`: "playlist"
   - `albums`: "album"
   - `tracks`: "liked songs", "songs", "tracks", "saved", or an id with `collection` / `tracks` / `songs`
3. Cache the map once it finds anything; an empty map is retried on the next call.

A kind with no matching container gives an empty page, so the tab shows "Nothing here yet." rather than an error.

## Design

- `SmapiService.browse(id, index, count) -> (items, raw_count)`: one `getMetadata` call; children whose
  `item_type` is `track`, `album` or `playlist` are mapped like search results, folders are skipped;
  `raw_count` is the number SoCo returned before mapping, for paging. The provider keeps only the kind the tab
  asked for and drops items with no Spotify URI.
  `SmapiService.containers(id) -> [(id, title)]`: the same call, containers only, for discovery.
- `providers/smapi_library.py`: the pure matcher `match_library(root, library)` and `LIBRARY_KINDS`.
- `SmapiProvider` gains `Capability.LIBRARY`, `library_kinds = ["playlists", "albums", "tracks"]` (the same names
  as `spotify_web`, so the client, Home sections and saved tabs don't care which backend is active) and
  `library(kind, cursor)`. Cursor is the next index as a string; page size 50.
- `SpotifySlot.library_kinds` returns the active backend's kinds (it returned `[]` for the Sonos link).
- `spotify_uri_in` also reads user-scoped playlist ids (`spotify:user:<u>:playlist:<id>`) and normalises them to
  `spotify:playlist:<id>`, which is what library playlists often carry.

When both are linked, the web sign-in stays active for everything (unchanged). It has the richer library
(paging totals, editing, saving), and refs are equal on both paths, so nothing else changes.

## Play URIs

Unchanged. Library items get the same refs as search results (`spotify:<kind>:spotify:<kind>:<id>`) and play
through `spotify_target`: with the Sonos-linked account, `x-sonos-spotify:` for tracks and
`x-rincon-cpcontainer:1004206c…`/`1006206c…` for albums and playlists, with the account's DIDL `desc`; without one,
an `open.spotify.com` share link. Liked songs are listed track by track; the "Liked songs" container itself is not
a playable item.

## Web

The Library already renders any provider tab from `/music/providers`. The only change is labels: kind `tracks`
shows as "Liked songs" (it is Spotify's saved tracks on both backends), other kinds stay capitalised.

## Side effect: Home

`playlists` becomes an offered Home section for a Sonos-linked Spotify (Home's `library_kind` matches
`playlists`). Not added to the default layout, which only uses `recent`/`suggestions`.

## Out of scope

- Opening a Sonos-link playlist or album to see its tracks (`children`); rows play the whole thing.
- Artists and podcasts from the SMAPI library.
- Any HA change.

## Tests

- Matcher: English titles, ids only, library under root, nothing found.
- `SmapiService.browse`/`containers` against the SoCo stand-in.
- `SmapiProvider.library`: kinds, paging cursor, refs, empty page for a missing container, auth expiry.
- Slot and REST: a Sonos-linked Spotify lists `library` and the three kinds, and
  `GET /music/spotify/library/playlists` returns items.
- Web: the "Liked songs" label.
