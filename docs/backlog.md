# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Music accounts and Spotify (from the M3 v2 live test, 2026-11-23)
- Accounts sheet: the "own developer app" Client ID field only shows while Spotify is not connected. Someone linked via Sonos can't switch to a dev app without disconnecting first, and the sheet doesn't say so.
- Dev-app connect needs the user to paste back the address they land on (the redirect goes to `127.0.0.1`). It works, but it's the roughest step. A hint about what to copy would help, or a hosted redirect page if we ever have one.
- Spotify's Feb 2026 API: playlist removes must not send `snapshot_id`, because with it Spotify answers 200 and removes nothing. Removing one copy of a duplicated track is no longer possible on Spotify, since a remove deletes every copy of that URI. The snapshot Spotify returns right after an edit can be stale.
- Sonos-link (SMAPI) Spotify is search-only. Its tracks are edited through Sonos playlists, which the add sheet offers, and "New playlist" now goes to Sonos. Search through the Sonos link hasn't been live-tested; the live run searched through the dev app, which gives the same refs.

## Library (found 2026-11-24 on the HA card, 0.6.0)
- The source chips read "Sonos, Sonos". `library-view.ts` `tabs()` puts its own Sonos tab first and then adds every connected library provider, and the server's provider list includes `sonos`. Same bug in the standalone web app. Fixed in PR #13: `loadProviders()` skips `sonos`, tested in `test/library.test.ts`. Remove this entry once it ships.

## Not checked yet
- Room switcher, queue and group sheets on a real iPhone after the 17pt body change (checked at 390×844 in a browser only).
- Landscape safe-area insets.
