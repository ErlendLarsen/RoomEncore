# RoomEncore

A fast, local controller for Sonos speakers. RoomEncore runs on your own server (Docker or as a Home Assistant add-on), gives you a Spotify-style web app, and exposes everything — playback, grouping, queue, search, scenes — through an API that Home Assistant and other clients can use. The speakers always play music directly from the service, so control stays instant and in sync with the Sonos app and other controllers.

**Status:** early development (milestone 1: server core).

## Install

Coming with the first release: Docker Compose and a Home Assistant add-on.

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
