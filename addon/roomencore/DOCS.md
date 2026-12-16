# RoomEncore

Runs the RoomEncore server on your Home Assistant host.

- **Port:** 8584 (`http://<ha-host>:8584/api/v1/health`).
- **Token:** on first start a token is generated and printed in the add-on **Log** tab.
  Use it as `Authorization: Bearer <token>`. It is stored in the add-on's `/data`.
- **Host network:** the add-on uses the host network so it can discover speakers
  and receive their events. Speakers must be on the same LAN as Home Assistant.
- **Country:** pick it in RoomEncore under **Settings › Country**; it sets the Apple Music catalogue used while signed out and by Home Assistant's search action. A signed-in account uses its own country in the app. **Automatic** uses Home Assistant's country, then `us`.

RoomEncore is not affiliated with Sonos. Speakers play music from the service directly;
RoomEncore never streams audio.

## HTTPS

Put a certificate in Home Assistant's `/ssl` folder (for example from the Let's Encrypt app)
and set `certfile`/`keyfile` in the app's Configuration tab (for example `fullchain.pem` and
`privkey.pem`). Both are empty by default, so the app serves plain HTTP until you opt in. When
both files exist and load, port 8584 answers both HTTP and HTTPS. HTTPS lets the web app cache
itself for offline start. For HTTPS, use the hostname the certificate names, not the LAN IP. If a file is
missing the app serves HTTP only and logs `HTTPS off: certificate not found`. If a file cannot be read, the
key belongs to another certificate or the key is password-protected, it does the same and logs
`HTTPS off:` with `cert_unreadable`, `key_mismatch` or `key_encrypted`. A renewed certificate is picked up
within about a minute, without a restart.

The [HTTPS guide](https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md) covers the name, the
Let's Encrypt app, renewal and troubleshooting.

**Warning:** Plain `http` is not encrypted: the token and pairing codes travel in clear text. Use the `https` address outside your home network, and don't expose port 8584 to the internet.
