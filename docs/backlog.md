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

## Added music services (0.24.0, 0.25.0)
- SoundCloud refuses the sign-in (`NOT_AUTHORIZED`), so no sign-in window opens. Other services may do the same; the app only says it failed.
- The speaker accepts a service's Sonos address only when the service is added in the Sonos app. Otherwise "play now" falls back to the stream address: no queueing, and some items are refused both ways. The Add a service sheet now says to add it in the Sonos app too; Sonos does not list which services are added.
- No way to tell which services are added without playing a real item, so the Add list shows the whole catalogue.
- Discover shows nothing from added services.
- A removed service's items stay in your lists, and its Home section can only be hidden.
- Adding to a hidden Home section says "Added" but nothing shows.
- Two devices adding to the same Home list at once can lose one item.
- A signed-out service's item does not say to sign in again.
- Opening a show from search lists at most 50 entries.
- The queue is one Sonos list: it cannot tell songs you added by hand (Spotify's "Next in queue") from the rest of an album or playlist, so it has no such sections.
- Lists load more as you scroll in Search and Library only. A playlist page stays at one page (editing works on what was loaded), an album page loads up to 20 pages at once, and the party guest search is one page of 20.

## Radio, podcasts and Your queue (0.25.0)
- The stream-address mapping is lost on a server restart. (The resume position is kept, and follows its track when earlier rows are removed or moved.)
- "Play now" never queues an episode, so lining up several takes "Add to queue".
- The stream-address fallback plays an https station over plain http (`x-rincon-mp3radio`).
- One extra speaker call per group on every state refresh.
- UPnP 701 has been seen on play and not reproduced; the warning in the log now names the item.
- With shuffle on, the speaker reports the wrong position for a queued item, so "play now" of a song may start another one.

## Seen in the server log, not looked into
- "home failed" with `FileNotFoundError` for one added service; the warning now carries the message, so read it next time it shows.
- Some album art requests answer 502; the warning now names the speaker and the error.

## Not checked yet
- The 0.26.0 Spotify sheet in a browser, and a real Sonos login finishing by itself (unit tests only).
- Discover Weekly showing on Discover and Home after "Add Discover Weekly".
- Radio and podcast players, Your queue, Add a Service and publish dates in a browser, on a phone with the keyboard open, and in the Home Assistant card.
- A private app queue (such as Apple Music radio) across a podcast episode, then Resume.
- The Docker compose file and certbot commands in the HTTPS guide have never been run.
- The HTTPS guide's Let's Encrypt and renewal steps, followed from scratch by a new user.
- The HTTPS page with "Test from this device", and Settings › Country, on a real phone.
- The country list against Apple Music's current storefronts.
- Speaker switcher, queue and group sheets on a real iPhone after the 17pt body change (checked at 390×844 in a browser only).
- Landscape safe-area insets.
