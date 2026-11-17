# RoomEncore

Runs the RoomEncore server on your Home Assistant host.

- **Port:** 8584 (`http://<ha-host>:8584/api/v1/health`).
- **Token:** on first start a token is generated and printed in the add-on **Log** tab.
  Use it as `Authorization: Bearer <token>`. It is stored in the add-on's `/data`.
- **Host network:** the add-on uses the host network so it can discover speakers
  and receive their events. Speakers must be on the same LAN as Home Assistant.

RoomEncore is not affiliated with Sonos. Speakers play music from the service directly;
RoomEncore never streams audio.
