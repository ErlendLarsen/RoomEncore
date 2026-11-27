# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Music accounts and Spotify (from the M3 v2 live test, 2026-11-23)
- Accounts sheet: the "own developer app" Client ID field only shows while Spotify is not connected. Someone linked via Sonos can't switch to a dev app without disconnecting first, and the sheet doesn't say so.
- Dev-app connect needs the user to paste back the address they land on (the redirect goes to `127.0.0.1`). It works, but it's the roughest step. A hint about what to copy would help, or a hosted redirect page if we ever have one.
- Spotify's Feb 2026 API: playlist removes must not send `snapshot_id`, because with it Spotify answers 200 and removes nothing. Removing one copy of a duplicated track is no longer possible on Spotify, since a remove deletes every copy of that URI. The snapshot Spotify returns right after an edit can be stale.
- Sonos-link (SMAPI) Spotify is search-only. Its tracks are edited through Sonos playlists, which the add sheet offers, and "New playlist" now goes to Sonos. Search through the Sonos link hasn't been live-tested; the live run searched through the dev app, which gives the same refs.

## Play history (M5b, 0.7.0)
- Compilation albums don't collapse: the "same album and artist" rule sees a new artist on each track, so a compilation played from the Spotify app writes one row per artist.
- Playlists started from the Spotify app are recorded track by track (there's no playlist context in the track state).
- Home reads the last 90 days of plays on every load. Fine at today's size (max 20,000 rows); cache or pre-aggregate if Home gets slow.
- `recorder.start()` can hang if subscribing to state fails before the store is ready. Startup has never hit it; add a timeout.
- A play that was already being recorded can land just after "Clear play history", leaving one row.
- Switching source without a pause in between (e.g. TV straight to Spotify) isn't recorded until the 30 s timer sees a new track.
- Home still shows the history shelves when "Remember what's played" is off. Decide whether off should also hide them.

## Player menu (8a.3)
- **TV Autoplay** and **Switch to TV** in the player's "…" menu: the API has no endpoint for either yet.
- **Radio from this track**: needs an API that starts a station seeded from a track.
- **View artist**: needs an artist page and an API route to open one from a track.
- **View album**: the API can open an album (`GET /music/albums/{service}/{album_id}`), but `Track` carries only the album title, no id or ref. Add an album id or ref to `Track` on the server, then add a menu item that pushes `re-album`.

## Not checked yet
- Speaker switcher, queue and group sheets on a real iPhone after the 17pt body change (checked at 390×844 in a browser only).
- Landscape safe-area insets.
