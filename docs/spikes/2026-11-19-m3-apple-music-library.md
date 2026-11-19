# M3 spike: Apple Music library, radio and playlist editing (findings)

Date: 2026-11-19 · Household: Living Room (Sonos Arc Ultra), Sonos S2 · Storefront `no` · Scripts: `spike/m3_am_token.py`, `spike/m3_am_api.py`, `spike/m3_am_play.py` (throwaway). All playback at volume 0.

Supersedes the Apple Music part of the M0 decision ("personal library only via Sonos favourites").

## How auth works

| Piece | Where it comes from | Lifetime | Notes |
|---|---|---|---|
| Developer token (ES256 JWT, `iss: AMPWebPlay`) | Scraped at runtime from the music.apple.com web player JS bundle (`/assets/index~*.js`); the bundle holds 3 JWTs, pick `iss == "AMPWebPlay"` | ~70 days (`exp - iat`) | No Apple account or developer programme needed. Requests must send `Origin: https://music.apple.com` (claim `root_https_origin: ["apple.com"]`). Re-scrape on expiry or on 401. |
| Music-User-Token | The user's `media-user-token` cookie from music.apple.com (spike: copied by hand into `spike/.tokens/am_user_token`) | ~180 days (per Music Assistant) | Personal secret, store server-side only. The product needs a sign-in flow that obtains it (open question for the design). |

Base URL: `https://amp-api.music.apple.com` (the web player's host). Headers: `Authorization: Bearer <dev>`, `Music-User-Token`, `Origin`, `Referer`.

## Results

| Capability | Endpoint | Result |
|---|---|---|
| Catalogue search | `GET /v1/catalog/{sf}/search?types=songs…` | ✅ Works with the dev token alone (artwork, durations, audio traits). Replaces the 20 req/min iTunes Search API. |
| Storefront | `GET /v1/me/storefront` | ✅ `no` |
| Library playlists | `GET /v1/me/library/playlists?limit=100` | ✅ 44 playlists, each with `canEdit` (user-made) vs read-only (added Apple playlists) |
| Personal station | `GET /v1/catalog/{sf}/stations?filter[identity]=personal` | ✅ `ra.u-…` "<name>'s Station". (`/v1/me/stations/personal` is 404.) |
| Recent stations | `GET /v1/me/recent/radio-stations` | ✅ personal, Discovery Station (`ra.q-…`), genre stations, live radio (`ra.<num>`, DRM stream) |
| Recommendations | `GET /v1/me/recommendations` | ✅ shelves: Made for You, Recently Played, New Releases for You, genre, Stations for You |
| Recently played / heavy rotation | `/v1/me/recent/played`, `/v1/me/history/heavy-rotation` | ✅ |
| Create playlist | `POST /v1/me/library/playlists` | ✅ 201 |
| Add tracks | `POST /v1/me/library/playlists/{id}/tracks` (catalogue `songs` ids) | ✅ 204; become `library-songs` `i.…` |
| Reorder (replace track list) | `PUT /v1/me/library/playlists/{id}/tracks` with full ordered list | ✅ 204 (undocumented) |
| Remove track | `DELETE /v1/me/library/playlists/{id}/tracks?ids[library-songs]=i.…&mode=all` | ✅ 204 (undocumented) |
| Rename | `PATCH /v1/me/library/playlists/{id}` | ✅ 204 (undocumented) |
| Delete playlist | `DELETE /v1/me/library/playlists/{id}` | ✅ 204; gone from listing; direct GET returns an empty tombstone (undocumented) |

Library changes sync to Apple Music apps after ~3 s.

## Playing on Sonos (household-linked Apple Music account)

Apple API ids map directly onto Sonos item ids; no SMAPI call needed. Account constants (`sn=3`, desc `SA_RINCON52231_X_#Svc52231-…-Token`) read from an existing Apple Music Sonos favourite; the product must discover them per household (favourites, or the household's music-service accounts).

| Item | URI | DIDL item id / class | Result |
|---|---|---|---|
| Library playlist `p.…` | `x-rincon-cpcontainer:1006206clibraryplaylist%3Ap.<id>?sid=204&flags=8300&sn=3` → `AddURIToQueue` | same id, `object.container.playlistContainer` | ✅ playing in 3.6 s (playlist not a favourite) |
| Catalogue playlist `pl.…` (incl. Made for You) | `x-rincon-cpcontainer:1006206cplaylist%3Apl.<id>?…` | same | ✅ 3.5 s, 25 tracks |
| Station `ra.…` | `x-sonosapi-radio:radio%3Ara.<id>?sid=204&flags=8300&sn=3` → `SetAVTransportURI` | `100c706cradio%3A…` (prefix not checked), `object.item.audioItem.audioBroadcast` | ✅ 2–5 s, new track each start |
| Library album | `x-rincon-cpcontainer:1004206clibraryalbum%3A…` (from favourites, M0) | | not re-tested |

## Verified URI table (M3 Task 1, 2026-11-19)

Checked with `spike/m3_uri_check.py`, Living Room at volume 0. Every row: `AddURIToQueue` with the DIDL below, then `play_from_queue(0)`. Ids are public catalogue items (iTunes search, a public Spotify editorial playlist).

| Item | URI | DIDL item id / class | Result |
|---|---|---|---|
| Apple song | `x-sonos-http:song%3A<id>.mp4?sid=204&flags=8232&sn=<sn>` | `10032020song%3A<id>`, `object.item.audioItem.musicTrack` | ✅ playing in 2.4 s |
| Apple catalogue album | `x-rincon-cpcontainer:1004206calbum%3A<id>?sid=204&flags=8300&sn=<sn>` | same id, `object.container.album.musicAlbum` | ✅ 2.7 s, 5 tracks |
| Apple library album | `x-rincon-cpcontainer:1004206clibraryalbum%3Al.<id>?…` | same id, `musicAlbum` | not re-tested (needs a library id from the Apple API); pattern from M0 favourites. Fallback: share link |
| Apple library song (seen in queues) | `x-sonos-http:librarytrack%3Ai.<id>.mp4?sid=204&flags=8232&sn=<sn>` | | observed, not played |
| Spotify track | `x-sonos-spotify:spotify%3Atrack%3A<id>?sid=9&flags=8232&sn=<sn>` | `00032020spotify%3Atrack%3A<id>`, `musicTrack` | ✅ 2.3 s |
| Spotify album | `x-rincon-cpcontainer:1004206cspotify%3Aalbum%3A<id>?sid=9&flags=8300&sn=<sn>` | same id, `object.container.album.musicAlbum` | ✅ 1.5 s |
| Spotify playlist | `x-rincon-cpcontainer:1006206cspotify%3Aplaylist%3A<id>?sid=9&flags=8300&sn=<sn>` | same id, `object.container.playlistContainer` | ✅ 1.6 s, 50 tracks |

Findings:

- **Spotify is `sid=9` on this household, not 12.** Real queue items read `x-sonos-spotify:…?sid=9&flags=8232&sn=2`; SoCo's service list also gives Spotify sid 9, service type 2311. Do not hard-code 12; take sid from the household (queue/favourite URIs, else the service list).
- **desc** is `SA_RINCON<type>_X_#Svc<type>-<suffix>-Token`, with type = sid·256+7 (Apple 52231, Spotify 2311). Spotify accepted suffix `0` (`SA_RINCON2311_X_#Svc2311-0-Token`). Apple's suffix is household-specific and must be read from a favourite or queue metadata.
- **sn** comes from existing URIs (Apple `sn=3`, Spotify `sn=2` here). Queue item URIs carry it even when there is no favourite, so discovery should read favourites, then the queue.
- **Account listing** (`/status/accounts` via SoCo `Account.get_accounts`) returned one unrelated account with `sn=0` and no desc: not usable for discovery.
- **SMAPI Spotify search** needs AppLink auth, so item ids could not be checked by search. Sonos queue URIs embed the plain Spotify URI (`spotify:track:<id>`), so refs can use Spotify URIs as ids.
- Apple songs play with `flags=8232` (what Sonos itself writes); 8224 was not needed.

Not tested (M2 spike): single songs by id (expect `x-sonos-http:song%3A<id>.mp4?sid=204…`), live DRM radio (`ra.<num>`), skipping on stations.

## Risks

- **Unofficial.** The web-player token and the `amp-api` host are Apple's private web endpoints. Apple can rotate the bundle format or tighten origin checks. Music Assistant has relied on this for a while. Keep it behind one provider, so a fallback (the user's own developer key, then the public API) can be added without touching the rest.
- **User token entry** is the clumsy part: today it means copying a cookie. Design options: an embedded MusicKit JS sign-in page served by RoomEncore (needs an apple.com origin, so probably not), a guided copy-the-cookie screen, or a small helper.
- Personal user token = full access to the Apple Music account; store it like the API bearer token (server data dir, never sent to clients).

## Decision input for M3

Apple Music becomes a full provider: search, library, playlists (read and full edit for user-made ones), personal/Discovery/genre stations, recommendations, and playback by id. Sonos favourites are no longer needed for personal content.
