# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Music accounts and Spotify (from the M3 v2 live test, 2026-11-23)
- Spotify's Feb 2026 API: playlist removes must not send `snapshot_id`, because with it Spotify answers 200 and removes nothing. Removing one copy of a duplicated track is no longer possible on Spotify, since a remove deletes every copy of that URI. The snapshot Spotify returns right after an edit can be stale.
- Sonos-link (SMAPI) Spotify is search-only. Its tracks are edited through Sonos playlists, which the add sheet offers, and "New playlist" now goes to Sonos. Search through the Sonos link hasn't been live-tested; the live run searched through the dev app, which gives the same refs.

## Play history (M5b, 0.7.0)
- Playlists started from the Spotify app are recorded track by track (there's no playlist context in the track state).
- Home reads the last 90 days of plays on every load. Fine at today's size (max 20,000 rows); cache or pre-aggregate if Home gets slow.
- Switching source without a pause (e.g. TV straight to Spotify) is recorded after 30 s on the new track, by design.

## HTTPS setup (found on first public install, 2026-12-15)
- With a certificate set, port 8584 serves HTTPS only, and a page or request over plain `http://` fails with "The network connection was lost". Nothing in the app says so.
- Add a guided HTTPS setup: explain what it needs (a certificate and a hostname it names), check the files, show the working address, and say clearly that the app is then reached over HTTPS only.
- Or refuse plain HTTP in the web UI altogether, or redirect it to HTTPS when a certificate is set.
- Settings should show the real error when a save fails, not a fixed "Couldn't save the address" message.
- Docs still say `http://<host>:8584` for pairing by code; show the `https` form when HTTPS is on.

## Not checked yet
- Speaker switcher, queue and group sheets on a real iPhone after the 17pt body change (checked at 390×844 in a browser only).
- Landscape safe-area insets.
