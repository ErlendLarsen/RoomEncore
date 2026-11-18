# RoomEncore

Runs the RoomEncore server on your Home Assistant host.

- **Port:** 8584 (`http://<ha-host>:8584/api/v1/health`).
- **Token:** on first start a token is generated and printed in the add-on **Log** tab.
  Use it as `Authorization: Bearer <token>`. It is stored in the add-on's `/data`.
- **Host network:** the add-on uses the host network so it can discover speakers
  and receive their events. Speakers must be on the same LAN as Home Assistant.

RoomEncore is not affiliated with Sonos. Speakers play music from the service directly;
RoomEncore never streams audio.

## HTTPS

Put a certificate in Home Assistant's `/ssl` folder (for example from the Let's Encrypt app)
and set `certfile`/`keyfile` in the app's Configuration tab (defaults: `fullchain.pem`,
`privkey.pem`). If both files exist the app serves HTTPS on port 8584, which lets the web
app cache itself for offline start. Otherwise it serves plain HTTP and logs
`HTTPS off: certificate not found`.
