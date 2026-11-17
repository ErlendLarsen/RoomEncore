# M0 spike: music search and playback (findings)

Date: 2026-11-17 · Household: Living Room (Sonos Arc Ultra), Kitchen + Bathroom (IKEA SYMFONISK Bookshelf), Sonos S2 · SoCo 0.32.3

## Results

| Path | Apple Music | Spotify | Notes |
|---|---|---|---|
| Search via Sonos SMAPI (household-linked token) | ❌ No | ✅ Yes | Apple: `getAppLink` returns `SOAP-ENV:Server` error on every attempt, before any login. Spotify: one-time link (user opens a Sonos-hosted URL and logs in), then search works. 0.4–0.5 s per search (1.2 s first call). |
| Play a SMAPI search result (`add_to_queue(item)`) | n/a | ✅ Yes | Playing 2.5 s after call. |
| Play a share link (`ShareLinkPlugin.add_share_link_to_queue`) | ✅ Yes | (not tested; documented as supported) | Apple Music album URL from the public iTunes Search API (no key, no login) → full album (11 tracks) queued, playing 2.8 s after call. |
| Sonos favourites (`get_sonos_favorites`) | ✅ Yes | (not tested) | Container favourites (playlists) must be enqueued (`add_to_queue(fav.reference)`), not `play_uri` (UPnP 714). A 2,166-track playlist enqueued successfully but took >20 s (SoCo read timeout hit, operation still completed). |

The queue used is the speakers' own Sonos queue, so Sonify and the Sonos app see the same queue by design.

## Decision for the M3 music layer

- **Spotify:** search and browse through Sonos SMAPI with a one-time in-app link flow (`MusicService.begin_authentication` / `complete_authentication`). No developer account needed. Tokens stored server-side per household.
- **Apple Music:** SMAPI is unusable. Use **catalogue search via the public iTunes Search API** (`itunes.apple.com/search`, country = user setting), then **play/enqueue via Apple Music share links** through SoCo's ShareLinkPlugin. Personal Apple Music library and playlists come through **Sonos favourites** (the user saves them in Sonify or the Sonos app). Limitation: no direct access to the user's Apple Music library or personal playlists beyond favourites. This is spec §5 fallback 3, upgraded with catalogue search.
- **Other services:** try SMAPI first (same as Spotify). Share links exist for Spotify, Tidal, Deezer and Apple Music.

## Implications for M1 (server core)

- `enqueue` of large containers can take more than 20 s. Use a long timeout (≥ 60 s) for enqueue calls, never block the event loop, and return 202-style "accepted" plus a `queue_changed` push when done, rather than holding the HTTP request.
- `enqueue` must accept share links as well as URI + DIDL metadata.
- The `RINCON_…` uids above are this household's real ids (useful for manual checks).
