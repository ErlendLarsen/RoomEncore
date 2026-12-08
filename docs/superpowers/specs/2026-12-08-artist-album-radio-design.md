# View album, View artist, Start Radio

## Why
From a song you like, you should be able to go to its album or artist, or keep going with similar music, without opening the Spotify app.

## Goals
- A "…" menu on any Spotify song (search, library, album, queue rows) and the player's "…" menu offer **View album**, **View artist** and **Start Radio**.
- The artist page shows, in order: image and name, top songs (10), singles, albums. Songs play like other song rows; releases open the album page.
- Start Radio fills the Sonos queue with the song and about 49 similar ones.

## Not in this work
TV controls, play-history grouping, HA actions and cards, the party guest page, endless radio.

## Approaches (picked: A, 2026-12-08)
- **A. Sonos-linked Spotify, developer app only to split singles from albums.** Has top songs and song radio. Checked live.
- B. Developer app only. No top songs or recommendations for new apps.
- C. Outside service (Last.fm). Another account, and plays leave the house.

## Checked live (2026-12-08)
- A track's SMAPI metadata gives `artist_id` and `album_id`.
- Browsing `spotify:artist:<id>` gives an artist-radio program, a `spotify:artistTopTracks:<id>` folder and releases (albums first, singles mixed in, no type field). Pages cap at 50.
- Browsing `spotify:album:<id>` gives its tracks.
- `get_extended_metadata(track)` names `spotify:trackRadio:<id>`; browsing it gives 50 tracks, the seed first in the one case tried.
- Artist search results carry the artist image.

## Behaviour
- **Which items show.** Only for Spotify songs, and only when the Sonos link is connected. Otherwise hidden, not greyed out. A developer app alone is not enough. A song counts as Spotify whenever its URI carries a Spotify track id, including Sonos playlists, favourites and station URIs (`x-sonosprog-spotify:`). Music cast from the Spotify app gets the items if its URI carries the id (not verified).
- **HA cards** share these menus and do not show the three items. The full panel does.
- **One artist page.** Every Spotify artist (search, library, View artist) opens the new page. It loads all releases, up to 200.
- **Artist and album data** come from the Sonos link, also when the developer app is connected.
- **Singles vs albums.** With the developer app, two sections: Singles, then Albums. Without it, or if that call fails, one section "Albums and singles".
- **Artist image.** From the Sonos link if it gives one for an artist id (not verified), else the developer app, else a placeholder.
- **A song with several artists** opens the first one Spotify names.
- **Start Radio on the song playing from the queue:** it keeps playing, the songs after it are replaced by the radio. Earlier songs stay. Paused counts as playing.
- Start Radio turns shuffle off, so the queue plays in the order listed.
- **Start Radio on any other song** (or when TV or a station is playing): the queue is replaced, the song plays first, then the radio.
- The seed is never listed twice. A song with no radio changes nothing and says so.
- Lookup failures show "Couldn't load this" with Try again; an expired link asks to relink, as elsewhere.

## Build
Two slices, each its own PR and release:
1. **View album and View artist:** server lookup from a track ref to album and artist, album and artist contents over the Sonos link, artist page, menu items.
2. **Start Radio:** an API call taking a group and a track ref, queue filling, menu items.

Constraints: tests use fakes only; we never stream; docs (`docs/api.md`, `docs/guides/web-app.md`) change in the same PR; slice 1 also drops TV Autoplay and Switch to TV from `docs/backlog.md` (standard Sonos handles TV).

## Left to the builder
API shapes, caching, batching the queue writes, and the artist page layout (follow the album page).

## Apple Music (added 2026-12-08)
The same three menu items for Apple Music songs, with the same rules unless said here.
- **No sign-in needed.** Lookups use Apple's catalog with the web player's token. Storefront: the signed-in account's, else the country setting, else Home Assistant's country, else `us`. Without sign-in the provider offers only `links`.
- **Which songs.** Catalog songs only (numeric id). Library-only songs (`i.`) and library artists (`r.`) have no catalog id: no items, plain artist page.
- **Artist page.** Image, name, top songs (10), Singles, Albums (up to 100 of each).
- **Start Radio** plays Apple's station for the song at once (endless, no visible queue). It replaces what is playing; the queue is left as it is. Needs Apple Music linked in the Sonos app.
- Ruled out: filling the queue from Apple's undocumented station next-tracks call (needs a user token, unverified).
