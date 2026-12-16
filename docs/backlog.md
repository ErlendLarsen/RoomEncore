# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Music accounts and Spotify (from the M3 v2 live test, 2026-11-23)
- Spotify's Feb 2026 API: playlist removes must not send `snapshot_id`, because with it Spotify answers 200 and removes nothing. Removing one copy of a duplicated track is no longer possible on Spotify, since a remove deletes every copy of that URI. The snapshot Spotify returns right after an edit can be stale. RoomEncore refuses to remove only some copies; left that way (removing all and re-adding the kept ones could lose songs if it fails halfway).
- Sonos-link (SMAPI) Spotify has search and a Library tab, but can't edit Spotify playlists; that needs the developer-app sign-in. Its tracks can go to Sonos playlists, which the add sheet offers, and "New playlist" goes to Sonos. Search through the Sonos link hasn't been live-tested.

## Play history (M5b, 0.7.0)
- Playlists started from the Spotify app are recorded track by track (there's no playlist context in the track state).
- Test before designing: does Spotify's "currently playing" report playback on the speakers, with its playlist? If so, history could log the playlist once. Needs a new permission (sign in again) and only covers the account signed in through the developer app.
- Home reads the last 90 days of plays on every load. Fine at today's size (max 20,000 rows); cache or pre-aggregate if Home gets slow.
- Switching source without a pause (e.g. TV straight to Spotify) is recorded after 30 s on the new track, by design.

## HTTPS page (0.23.x)
- The wrong-port warning stays silent when the server cannot look up its own name (routers that hide private addresses), because it needs to know the name points at the server.
- A certificate file without its intermediate chain shows "On", though some phones reject it; only "Test from this device" catches it.
- Files that were bad at startup need a restart after fixing; only renewals are picked up live.

## Not checked yet
- The Docker compose file and certbot commands in the HTTPS guide have never been run.
- The HTTPS guide's Let's Encrypt and renewal steps, followed from scratch by a new user.
- The HTTPS page with "Test from this device", and Settings › Country, on a real phone.
- The country list against Apple Music's current storefronts.
- Speaker switcher, queue and group sheets on a real iPhone after the 17pt body change (checked at 390×844 in a browser only).
- Landscape safe-area insets.
