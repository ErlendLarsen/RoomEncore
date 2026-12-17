# Sonos music services

Add radio, podcast and streaming services from the Sonos catalogue, then browse, search and play them in RoomEncore. Speakers play straight from the service; RoomEncore never streams audio. Playing a podcast episode leaves your queue as it is (see [the player](web-app.md#player)). Some services' items are refused by the speakers when sent the usual way; **Play now** then plays the stream address the service gives, and they can't be added to the queue.

In the web app, use **Music accounts** › **Add a service** ([how](web-app.md#added-services)). The same steps over the API are below (`$BASE` and `$TOKEN` as in the [API reference](../api.md#basics)). In Home Assistant, adding, removing and signing in need an admin.

## Add a service

1. List what can be added: [`GET /music/catalog`](../api.md#get-apiv1musiccatalog). Sonos cannot say which services you use, so those seen in your favourites or recently played come first.
   Also add the service in the Sonos app: until then "play now" falls back to the stream address (no queueing, and some items won't play). Sonos can't say which services are added.
2. Add one by its `id`: [`POST /music/catalog/{sid}`](../api.md#post-apiv1musiccatalogsid). A service without a sign-in is ready at once.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/catalog
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/music/catalog/254
```

## Sign in

A service with `"login": true` needs linking once, even if the Sonos app already has it (the speakers' sign-in cannot be borrowed).

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}' $BASE/music/accounts/s303/connect
# open the returned url, sign in, then:
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}' $BASE/music/accounts/s303/complete
```

The token is stored in `<data dir>/music-tokens.json` (file mode 600) and is never logged. If the service later shows `needs_reconnect`, sign in again.

## Search

[Search](../api.md#get-apiv1search) covers added services too. Titles that match what you typed come first, and folders (shows, channels) are listed separately; when a search finds only a few folders, you see what is in them.

## Playlists

Playlists here are **Sonos playlists**: anything that can be queued can be added to one. The service's own playlists cannot be created or changed. Stations play at once and cannot be queued or added to a playlist.

## Not supported

- The service's own features: saving, liking, recommendations, artist pages.
- Services with any other kind of sign-in, which are not listed. Spotify and Apple Music are set up as described in [Music accounts](accounts.md).
- Party mode: guests cannot search an added service.
- A service that does not work with the standard Sonos protocol may refuse or misbehave; remove it.

## Remove

[`DELETE /music/catalog/{sid}`](../api.md#delete-apiv1musiccatalogsid) forgets the service and its sign-in in RoomEncore only. The Sonos app is not changed.
