# RoomEncore

A fast, local controller for Sonos speakers. RoomEncore runs on your own server (Docker or as a Home Assistant add-on), gives you a Spotify-style web app, and exposes everything — playback, grouping, queue, search, scenes — through an API that Home Assistant and other clients can use. The speakers always play music directly from the service, so control stays instant and in sync with the Sonos app and other controllers.

**Status:** early development.

## Quick start

1. In Home Assistant: Settings → Apps → Install app → ⋮ → Repositories, add `https://github.com/ErlendLarsen/RoomEncore`.
2. Install **RoomEncore** and start it. The API token is in the app's Log tab.
3. Open the web app from the app page. Docker is covered in the [install guide](docs/guides/install.md#docker); HACS and the dashboard cards are in the [guides](docs/README.md).

## Documentation

Everything else lives in [docs/README.md](docs/README.md): install, music accounts, scenes, automations, dashboard cards, the API reference and the Home Assistant integration.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Licence

Apache-2.0. See [LICENSE](LICENSE).

RoomEncore is an independent project. Not affiliated with Sonos, Inc. "Sonos" is a trademark of Sonos, Inc., used here only to describe compatibility.
