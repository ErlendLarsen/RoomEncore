# Install RoomEncore

You will have the RoomEncore server running on your network, with its web app on port 8584. Pick one way: the Home Assistant add-on, Docker, or a local run for development.

Whichever you choose, the server must be on the same LAN as your Sonos speakers. It uses the host network to find them and to receive their events.

## First-time checklist

1. Install and start RoomEncore with [Home Assistant](#home-assistant-add-on) or [Docker](#docker).
2. Read the API token from the log and connect a browser at `http://<host>:8584`.
3. Give the host a fixed address (a DHCP reservation in your router).
4. Set up [HTTPS](https.md): a name, a certificate and the two settings. **System › HTTPS** says whether it works.
5. Connect your [music account](accounts.md).
6. Add your phones: install the web app and [pair with a code](https.md#3-install-on-the-phone-and-pair).

## Home Assistant add-on

1. In Home Assistant, open Settings, Apps, Install app. Open the menu (three dots), choose Repositories and add `https://github.com/ErlendLarsen/RoomEncore`.
2. Install **RoomEncore** and start it.
3. Open the app's **Log** tab and copy the API token. It is generated on first start and kept in the add-on's `/data`.
4. Open `http://<ha-host>:8584` in a browser and paste the token when asked. `http://<ha-host>:8584/api/v1/health` answers without a token, which makes a quick check.

Options (the app's Configuration tab):

| Option | Default | Meaning |
| --- | --- | --- |
| `certfile`, `keyfile` | empty | File names in Home Assistant's `/ssl` folder. When both files exist and load, port 8584 answers both HTTP and HTTPS. |

The Apple Music country is not an app option: pick it in RoomEncore under **Settings › Country**.

HTTPS: put a certificate in `/ssl` (for example from the Let's Encrypt app), set `certfile` and `keyfile` (for example `fullchain.pem` and `privkey.pem`), and restart. The same port then answers both `http://` and `https://`. For HTTPS, use the hostname the certificate names, not the LAN IP. HTTPS lets the web app cache itself for offline start. If a file is missing or does not load, the app serves HTTP only and logs `HTTPS off:` with the reason. The [HTTPS guide](https.md) covers the name, the certificate, renewal and troubleshooting.

**Warning:** Plain `http` is not encrypted: the token and pairing codes travel in clear text. Use the `https` address outside your home network, and don't expose port 8584 to the internet. On the `https` page, connect with a code: see [the web app guide](web-app.md).

Local install without GitHub: copy `addon/roomencore` into the host's `local_apps` folder (with the Samba or SSH app), then App store, menu, Check for updates, **Local apps**, RoomEncore.

To connect Home Assistant itself, see the [integration reference](../integration.md). With the add-on, Home Assistant shows the discovered server under Settings, Devices & services, and you confirm it.

## Docker

1. On a Linux host on the same LAN as the speakers, fetch the example compose file and start it:

   ```bash
   curl -O https://raw.githubusercontent.com/ErlendLarsen/RoomEncore/main/docker/compose.example.yml
   docker compose -f compose.example.yml up -d
   ```

2. Read the API token from the log: `docker compose -f compose.example.yml logs`. It is also stored in `./data/token`. To choose your own, uncomment `ROOMENCORE_TOKEN` in the compose file.
3. Open `http://<host>:8584` and paste the token.

More phones don't need the token: on a connected device open **Settings › Add a phone** and scan the code ([Adding a phone](web-app.md#adding-a-phone)).

The example uses `network_mode: host`, which discovery needs, and keeps its data in `./data` (mounted at `/data`). The image is `ghcr.io/erlendlarsen/roomencore`.

For HTTPS with Docker, see the [HTTPS guide](https.md#2b-certificate-with-docker).

Settings come from environment variables. The ones most people use:

| Variable | Default | Meaning |
| --- | --- | --- |
| `ROOMENCORE_TOKEN` | generated | The API token. |
| `ROOMENCORE_PORT` | `8584` | Port. |
| `ROOMENCORE_DATA_DIR` | `/data` | Where the token, scenes and settings live. |
| `ROOMENCORE_COUNTRY`, `ROOMENCORE_SMAPI_SERVICES` | `us`, `Spotify` | Apple Music country (signed out, and Home Assistant's search action) and linked services; see [accounts](accounts.md#settings-that-matter). |
| `ROOMENCORE_CERTFILE`, `ROOMENCORE_KEYFILE` | none | Also serve HTTPS, on the same port, when both files exist and load. |

## Local development

You need [uv](https://docs.astral.sh/uv/). From `server/`:

```bash
uv run pytest -q          # tests (they use a fake backend, never real speakers)
uv run ruff check         # lint
ROOMENCORE_FAKE=1 ROOMENCORE_DATA_DIR=./.data uv run python -m roomencore
```

`ROOMENCORE_FAKE=1` starts three demo speakers, so you can try the API without speakers. The token is printed in the log and stored in `./.data/token`.

The server serves the web app only when `ROOMENCORE_WEB_DIR` points at a built copy. For the web app during development, run `npm run dev` in `web/`; it proxies `/api` to `http://localhost:8584` (change it with `ROOMENCORE_DEV_API`).

Checking against real speakers is manual: keep them muted or at low volume.

## Troubleshooting

- **No speakers appear.** The server and the speakers must be on the same network, and the server must use the host network (`network_mode: host` in Docker, already set for the add-on).
- **Lost the token.** Read it from the log, or from the `token` file in the data folder. To connect a phone, [add it with a code](web-app.md#adding-a-phone) from a device that's still connected.
- **401 from the API.** Send `Authorization: Bearer <token>`. See [authentication](../api.md#authentication).
- **Port 8584 is taken.** In Docker, set `ROOMENCORE_PORT`. The add-on's port is fixed.
- **HTTPS is off although you set files.** Check the names in the add-on log; both files must exist in `/ssl` and load. **System › HTTPS** names the problem; see [HTTPS troubleshooting](https.md#troubleshooting).
