# Generic Sonos music services: playback (findings)

Date: 2026-12-16. Script: `spike/m7_services.py`. Services: NRK Radio and TuneIn (no login), TuneIn (New) (AppLink).

## Results

| Case | Result | URI queued or set | The speaker then reports |
|---|---|---|---|
| Station, no login | plays | `x-sonosapi-stream:{q}?sid={sid}&flags=8224&sn=0` | `x-sonosapi-hls:` (NRK) or the raw `aac://` stream (TuneIn) |
| Station, sign-in | plays | same | raw `aac://` stream |
| Episode, `application/vnd.apple.mpegurl` | plays | `x-sonosapi-hls-static:{q}?sid={sid}&flags=8232&sn=0` | same scheme, flags and sn rewritten |
| Episode, `audio/vnd.radiotime`, sign-in | plays | `x-sonos-http:{q}?sid={sid}&flags=8224&sn=0` | `x-sonosapi-rtrecent:` |
| Episode in a Sonos playlist | plays | as the episode | same |
| Album or playable folder | not found on these services | untested | |

- The HLS episode does **not** play as `x-sonos-http`: the speaker skips to another queue item.
- `sn=0` is enough, also for the sign-in service. No favourite has to be saved first.
- DIDL as in the plan. No-login `desc` is `SA_RINCON{type}_`, sign-in `SA_RINCON{type}_X_#Svc{type}-0-Token`.
- `get_media_metadata` works for stations and episodes (`title`, `mimeType`, `itemType`), and answers "Item not found" for folders.
- Item types seen for folders: `container`, `collection`, `show`. NRK ignores the requested page size.
- Art URLs are `https`, or `http` on hosts that also serve `https`.

## Side finding
With the queue in shuffle mode, `AddURIToQueue` returned a position that was not where the item landed. Anything that plays or removes by that number can hit the wrong track. Find your own entry by URI.
