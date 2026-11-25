# RoomEncore

A fast, local controller for Sonos speakers. RoomEncore runs on your own server (Docker or as a Home Assistant add-on), gives you a Spotify-style web app, and exposes everything — playback, grouping, queue, search, scenes — through an API that Home Assistant and other clients can use. The speakers always play music directly from the service, so control stays instant and in sync with the Sonos app and other controllers.

**Status:** early development (server core, web app and music search/library through milestone 3).

## Music

- **Search** covers the Apple Music catalogue (iTunes Search API, no account needed; results are cached for 10 minutes because Apple allows about 20 requests a minute per IP) and any linked music services (Spotify by default).
- **Linking Spotify:** Library → Music services → Link → log in on the Sonos page that opens → back in the app, tap "Done – I've logged in". The token is stored in `<data_dir>/music-tokens.json` (file mode 600) and is never logged.
- **Library** shows Sonos favourites and Sonos playlists. Add a track to a playlist from the ⋯ menu (search, library, album, queue rows, now playing), or make one with "New playlist". Playlists are add-only.
- **Settings:** `ROOMENCORE_COUNTRY` (default `us`; the add-on option `country` defaults to `no`) picks the catalogue storefront. `ROOMENCORE_SMAPI_SERVICES` is a comma list of linked services to search (default `Spotify`). `ROOMENCORE_ADVERTISE_HOST` is the host Home Assistant is told to use when the add-on announces itself through Supervisor discovery (default `127.0.0.1`, which works because the add-on uses host networking). The announcement also says whether the add-on serves HTTPS (`certfile`/`keyfile` set), so HA connects with the right scheme.

## Licence

Apache-2.0. See [LICENSE](LICENSE).

RoomEncore is an independent project. Not affiliated with Sonos, Inc. "Sonos" is a trademark of Sonos, Inc., used here only to describe compatibility.

## Install

**Docker** (Linux host on the same LAN as the speakers):

```bash
curl -O https://raw.githubusercontent.com/ErlendLarsen/RoomEncore/main/docker/compose.example.yml
docker compose -f compose.example.yml up -d
```

The API token is printed in the log on first start (`docker compose logs`).

**Home Assistant app (add-on):** Settings → Apps → Install app → ⋮ → Repositories, add
`https://github.com/ErlendLarsen/RoomEncore`, then install **RoomEncore**. The token is in the app's Log tab.
For a local install, copy `addon/roomencore` into the host's `local_apps` folder (Samba or SSH app),
then App store → ⋮ → Check for updates → **Local apps** → RoomEncore.

## Home Assistant integration

The integration gives Home Assistant one `media_player` per room, `scene` entities for RoomEncore scenes, actions for automations (search, queue, play, enqueue, add to playlist, play scene), and the full-page `custom:roomencore-panel` card, which is the web app running through Home Assistant (no server URL or token in the browser). Details and examples: [docs/integration.md](docs/integration.md). A [presence blueprint](docs/integration.md#blueprints) switches away mode on and off from who is home.

**Install via HACS:** HACS → ⋮ → Custom repositories, add `https://github.com/ErlendLarsen/RoomEncore` with type **Integration**, then download **RoomEncore** and restart Home Assistant.

**Add the server:** if RoomEncore runs as the Home Assistant add-on, HA shows the discovered server under Settings → Devices & services; confirm it. Otherwise add the RoomEncore integration and enter the server URL and token.

**Next to the core Sonos integration:** both can run at the same time. RoomEncore's entities have their own ids (`media_player.roomencore_<room>`) and do not touch the core integration's.
