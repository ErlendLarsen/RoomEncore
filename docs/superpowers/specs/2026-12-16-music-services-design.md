# Any Sonos music service: design

## Intent
Services a household uses in the Sonos app (radio, podcasts, streaming) are missing from RoomEncore. Make any of them usable through one generic connector: browse, search, play.

## Goals
- Add a service from the Sonos catalogue inside RoomEncore.
- Browse the service's own folders, search it, play its stations, episodes, tracks and albums.
- Sign-in services use the same link sign-in as the Sonos-linked Spotify.
- Anything that can be queued can be added to a **Sonos** playlist.

## Non-goals
- No per-service code. A service that does not work with the generic path is unsupported.
- No service-side features: its playlists, saving, liking, recommendations, artist pages.
- No change to the Apple Music and Spotify providers (both are left out of the catalogue list).
- We never stream audio; speakers play from the service.

## Constraints
- Sonos has no list of the services a household has added. The user picks them. Services seen in favourites or recently played are suggested first.
- The speakers' own sign-in cannot be borrowed. Each sign-in service is linked once in RoomEncore.
- Playback is unverified until the spike (plan task 1). If a sign-in service needs the speaker account number, the user may have to save one favourite from it in the Sonos app.

## Approaches
1. **One generic connector over Sonos's service protocol (chosen).** Works for unknown services; some may refuse or misbehave.
2. Code per service: deeper, but exactly the work to avoid.
3. Show only saved Sonos favourites: no new code, but nothing can be browsed or searched.

## Behaviour
- **Add service** (Music accounts, admins): searchable list, suggestions on top. No-login services are ready at once; the others open a sign-in link, then "Done, I've logged in".
- **Library:** each ready service is a tab showing its root folders.
- **Search:** ready services are included. Folders such as podcast series appear under Playlists and open like folders.
- **Stations** play at once. They have no queue, "play next" or playlist actions. Party mode is unchanged.
- **Remove** forgets the service and its sign-in in RoomEncore only.
- **Failures** stay inside the service: its tab or search group says so.

## Left to the builder
Layout details of the add sheet, within the existing sheet styles.
