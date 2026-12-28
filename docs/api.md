# RoomEncore API reference

The REST API of the RoomEncore server. Every route sits under `/api/v1`. This file is checked against the running app by `server/tests/test_docs_api.py`: each route has exactly one `### METHOD /path` section. The machine-readable spec is [`docs/api/openapi.json`](api/openapi.json).

## Contents

- [Basics](#basics)
- [Health and state](#health-and-state)
- [Speakers](#speakers)
- [Groups and playback](#groups-and-playback)
- [Queue](#queue)
- [Search](#search)
- [Suggestions](#suggestions)
- [Music](#music)
- [Library](#library)
- [Media](#media)
- [Scenes](#scenes)
- [Automations](#automations)
- [History](#history)
- [Settings](#settings)
- [Party](#party)
- [Pairing](#pairing)
- [Art](#art)
- [Websocket](#websocket)

## Basics

### Base URL

```
http://<host>:<port>/api/v1
```

The default port is `8584` (`ROOMENCORE_PORT`). When a certificate is configured the same port answers both HTTP and HTTPS. In the examples below, `$BASE` is `http://<host>:8584/api/v1` and `$TOKEN` is your API token.

### Authentication

Every route needs a bearer token, except `GET /health`, `POST /pairing/claim` (see [Pairing](#pairing)), `POST /party/join` and the art route (see [Art](#art)). The guest routes take a guest token instead (see [Party](#party)).

```
Authorization: Bearer <token>
```

Where the token comes from:

- `ROOMENCORE_TOKEN`, if set.
- Otherwise the server creates a random token on first start and stores it in `<data dir>/token` (mode 600). It is also logged once, at warning level, when it is created.

A missing or wrong token gives `401` with this body:

```json
{"error": "unauthorized"}
```

The WebSocket at `/api/v1/ws` takes the token as a `?token=` query parameter instead of a header.

### Conventions

- Queue positions are 0-based.
- Volumes are integers from 0 to 100.
- Request bodies are JSON (`Content-Type: application/json`). Responses are JSON, except `204` responses, which have no body.
- A speaker id is the Sonos player uid (`RINCON_...`). A group id is the id of its coordinator speaker, so a group's id equals its `coordinator_id`. Take ids from [`GET /state`](#get-apiv1state).
- Commands act on the speakers and the response returns once the speaker has accepted them. The new household state arrives on the WebSocket and in the next `GET /state`.

### Errors

A failure the server recognises returns a JSON body with a machine-readable `error` code and a human-readable `detail`:

```json
{"error": "not_found", "detail": "group nope not found"}
```

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | Well-formed, but not valid now: a position out of range, a bad ref, an unknown search kind. |
| 400 | `not_supported` | The music provider cannot do this. |
| 401 | `unauthorized` | Missing or wrong token. Body is `{"error": "unauthorized"}` with no `detail`. |
| 403 | `blocked` | The party host blocked this guest. |
| 403 | `not_editable` | The playlist cannot be edited by RoomEncore. |
| 404 | `not_found` | Unknown speaker, group or route. For an unknown route `detail` is the request path. |
| 409 | `conflict` | The request clashes with the current state, for example approving a request that is not pending. |
| 409 | `needs_link` | A music service needs to be linked before use. |
| 409 | `provider_not_connected` | The music provider is not connected. |
| 409 | `provider_auth_expired` | The provider's sign-in has expired; reconnect it. |
| 409 | `playlist_changed` | The playlist changed since it was read; reload and retry. |
| 422 | `limit_waiting` | A party guest has as many songs waiting as the host allows. |
| 422 | `limit_total` | A party guest has requested as many songs as the host allows in all. |
| 422 | (none) | The request failed validation. Body is FastAPI's `{"detail": [...]}` list, see below. |
| 502 | `speaker_error` | A speaker failed or could not be reached. |
| 502 | `service_error` | The music service returned an error. |
| 503 | `busy` | A music service is rate-limiting; try again later. |
| 503 | `unavailable` | The server is not running something the feature needs, for example speakers. |
| 429 | `rate_limited` | Too many attempts, for example party joins (10 a minute per client) or wrong pairing codes (5 a minute per client). |
| 500 | `internal_error` | A RoomEncore error that has no code of its own. |

A few routes, noted where they occur, return a plain `{"detail": "..."}` body instead. Otherwise two cases do not use this body. A wrong HTTP method on a known path gives `405` with FastAPI's default `{"detail": "Method Not Allowed"}`. An unexpected exception in a handler gives `500` with Starlette's plain-text body `Internal Server Error`, not JSON.

Ids in paths should be URL-encoded (`RINCON_A:1` becomes `RINCON_A%3A1`); a `:` may also be left as it is.

A `422` has no `error` code. Its `detail` is a list, one entry per bad field:

```json
{"detail": [{"type": "less_than_equal", "loc": ["body", "volume"],
             "msg": "Input should be less than or equal to 100",
             "input": 101, "ctx": {"le": 100}}]}
```

Each route below lists the errors it can return, beyond the `401` and `422` that apply to every route with parameters.

## Health and state

### GET /api/v1/health

Liveness check. Needs no token.

No request fields.

```bash
curl $BASE/health
```

```json
{"status": "ok", "version": "0.29.1", "https_url": "https://music.example.com:8584"}
```

| Response field | Type | Meaning |
| --- | --- | --- |
| `status` | string | Always `"ok"`. |
| `version` | string | Server version. |
| `https_url` | string or null | The HTTPS address: the public address if it is `https` and the certificate covers its host name, else the first non-wildcard DNS name in the certificate, with the port of the request's `Host` header (none if the header has none). Same rule as `address` in [`GET /api/v1/settings/https`](#get-apiv1settingshttps). |

`https_url` is `null` when no certificate is in use (none is configured, or it could not be loaded at startup), or when the public address is not an `https` one the certificate covers and the certificate has no non-wildcard DNS name. The names are those of the certificate the server loaded (at startup or at the last successful renewal), not of the file on disk.

Errors: none. (`HEAD /api/v1/health` also works and returns the headers only.)

### GET /api/v1/state

The whole household: every speaker and group, as a snapshot. This is the same object the WebSocket sends in its `state` message.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/state
```

```json
{
  "version": 1,
  "speakers": {
    "RINCON_DEMO_A": {
      "id": "RINCON_DEMO_A", "name": "Living Room", "model": "Fake", "ip": "127.0.0.1",
      "available": true, "volume": 20, "muted": false, "group_id": "RINCON_DEMO_A",
      "bass": 0, "treble": 0, "loudness": true, "eq_supported": true,
      "sub_gain": null, "surround_tv": null, "surround_music": null
    }
  },
  "groups": {
    "RINCON_DEMO_A": {
      "id": "RINCON_DEMO_A", "coordinator_id": "RINCON_DEMO_A",
      "member_ids": ["RINCON_DEMO_A"], "name": "Living Room", "playback": "stopped",
      "volume": 20, "muted": false, "track": null, "position_s": null, "position_at": null,
      "queue_position": null, "queue_version": 0, "shuffle": false, "repeat": "off",
      "crossfade": false, "sleep_timer_s": null, "sleep_timer_at": null,
      "audio_format": null
    }
  }
}
```

Top level:

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | integer | Counts up on every change to the snapshot. |
| `speakers` | object | Speakers by id. |
| `groups` | object | Groups by id. |

Speaker:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Sonos player uid, `RINCON_...`. |
| `name` | string | The speaker name set in Sonos. |
| `model` | string | Speaker model. |
| `ip` | string | Speaker IP address. |
| `available` | boolean | `false` when the speaker is offline. |
| `volume` | integer | 0-100. |
| `muted` | boolean | |
| `group_id` | string | The group this speaker belongs to. |
| `bass`, `treble` | integer | -10 to 10. |
| `loudness` | boolean | Loudness compensation. |
| `eq_supported` | boolean | `false` when the speaker has no EQ. |
| `sub_gain` | integer or null | Sub level, -15 to 15. `null` when the speaker has no sub. |
| `surround_tv` | integer or null | Surround level for TV sound, -15 to 15. `null` when the speaker has no surround speakers. |
| `surround_music` | integer or null | Surround level for music, -15 to 15. `null` when the speaker has no surround speakers. |

Group:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Same as `coordinator_id`. |
| `coordinator_id` | string | The speaker that leads the group. |
| `member_ids` | string[] | All speakers in the group, coordinator included. |
| `name` | string | The coordinator's name, plus ` + N` for N other members. |
| `playback` | string | `playing`, `paused`, `stopped` or `transitioning`. |
| `volume` | integer | Group volume, 0-100. |
| `muted` | boolean | |
| `track` | object or null | The current track, see below. |
| `position_s` | integer or null | Playback position in seconds, as of `position_at`. |
| `position_at` | number or null | Epoch seconds when `position_s` was read. Add the time since then while `playing`. |
| `queue_position` | integer or null | 0-based position of the current track in the queue. `null` while a station or episode plays outside the queue. |
| `resume_position` | integer or null | While a station or episode plays outside the queue, the position the queue was on; see [resume](#post-apiv1groupsgroup_idqueueresume). Else `null`. |
| `queue_version` | integer | Counts up whenever the queue changes. |
| `shuffle` | boolean | |
| `repeat` | string | `off`, `all` or `one`. |
| `crossfade` | boolean | |
| `sleep_timer_s` | integer or null | Seconds the sleep timer was set to, or `null`. |
| `sleep_timer_at` | number or null | Epoch seconds when the timer was set, or `null`. |
| `audio_format` | object or null | What the group is playing, as format badges, see below. `null` when nothing is known. |

Track (also used in the queue):

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string | |
| `artist`, `album` | string or null | |
| `art_url` | string or null | |
| `duration_s` | integer or null | |
| `uri` | string or null | The Sonos URI. |
| `service` | string or null | The music service, when known. |
| `kind` | string or null | `radio` (a live stream), `podcast` (an episode) or `null` (music). Players show no neighbouring covers for the first two. |
| `source` | string or null | The station name for `radio`, the show name for `podcast`, else `null`. For `radio`, `title` and `artist` are the song the stream sends (`title` is `""` when it sends none) and `art_url` is the station logo. |
| `published` | string or null | A podcast episode's release date, ISO 8601, when the speaker reports it. |
| `ref` | string | Added when a connected provider recognises the `uri`. |
| `raw_ref` | string | Added when no provider does: `sonos:raw:` plus the URL-safe base64 of the `uri`. Accepted wherever a playlist item is added. |

Audio format (`group.audio_format`): read from the soundbar's input format while the group plays the TV input, otherwise from the current track's metadata (the DIDL `res` mime type, `bitsPerSample` and `sampleFrequency`) or, failing that, the URI's file extension. Nothing is guessed: when none of these says anything, the field is `null`, and a format that is known but has no badge (an MP3, Dolby TrueHD, DTS) has an empty `badges` list.

| Field | Type | Meaning |
| --- | --- | --- |
| `badges` | string[] | Labels to show, in order. Each is one of `Dolby Atmos`, `Dolby Digital`, `Multichannel PCM`, `Stereo PCM`, `Lossless`, `Hi-Res`. Can be empty. |
| `source` | string | `tv` (from the TV input) or `track` (from the track's metadata). |
| `codec` | string or null | `flac`, `alac`, `wav`, `aiff`, `mp3`, `aac` or `ogg`; `null` for the TV and when unknown. |
| `bit_depth` | integer or null | Bits per sample, when the track says. |
| `sample_rate` | integer or null | Samples per second, when the track says. |
| `input_format` | string or null | The soundbar's own text for the TV input, such as `Dolby Atmos (DD+)`; `null` for tracks. |

Badges: `Lossless` is FLAC, ALAC, WAV or AIFF at up to 16-bit and 48 kHz (or when depth and rate are unknown); `Hi-Res` is the same codecs above 16-bit or above 48 kHz. On the TV input, `Dolby Atmos` is any Atmos stream, `Multichannel PCM` multichannel PCM, `Dolby Digital` other Dolby formats (Dolby Digital, Dolby Digital Plus), and `Stereo PCM` two-channel PCM.

A soundbar playing Atmos from the TV:

```json
"audio_format": {
  "badges": ["Dolby Atmos"], "source": "tv", "codec": null,
  "bit_depth": null, "sample_rate": null, "input_format": "Dolby Atmos (DD+)"
}
```

A 24-bit/96 kHz FLAC from a library share:

```json
"audio_format": {
  "badges": ["Hi-Res"], "source": "track", "codec": "flac",
  "bit_depth": 24, "sample_rate": 96000, "input_format": null
}
```

A streaming service that does not say: `"audio_format": null`. The TV input format is re-read with the rest of the group, so a change of format on the TV can take until the next speaker event or poll to show.

```bash
curl -s -H "Authorization: Bearer $TOKEN" $BASE/state \
  | jq '.groups[] | {name, audio_format}'
```

Errors: none beyond `401`.

## Speakers

### POST /api/v1/speakers/{speaker_id}/volume

Set one speaker's volume.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `speaker_id` | string (path) | yes | Speaker id. |
| `volume` | integer (body) | yes | 0-100. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"volume": 25}' $BASE/speakers/RINCON_DEMO_A/volume
```

Response: `204`, no body.

Errors: `404 not_found` (unknown speaker), `422` (volume outside 0-100), `502 speaker_error`.

### POST /api/v1/speakers/{speaker_id}/mute

Mute or unmute one speaker.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `speaker_id` | string (path) | yes | Speaker id. |
| `muted` | boolean (body) | yes | `true` to mute. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"muted": true}' $BASE/speakers/RINCON_DEMO_A/mute
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/speakers/{speaker_id}/eq

Set a speaker's bass, treble, loudness, sub level or surround levels. Send at least one; fields you leave out stay as
they are. The sub and surround levels only work on a speaker that has them: check that the field isn't `null` in the
state first.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `speaker_id` | string (path) | yes | Speaker id. |
| `bass` | integer (body) | no | -10 to 10. |
| `treble` | integer (body) | no | -10 to 10. |
| `loudness` | boolean (body) | no | Loudness compensation on or off. |
| `sub_gain` | integer (body) | no | Sub level, -15 to 15. Only for a speaker with a sub. |
| `surround_tv` | integer (body) | no | Surround level for TV sound, -15 to 15. Only for a speaker with surround speakers. |
| `surround_music` | integer (body) | no | Surround level for music, -15 to 15. Only for a speaker with surround speakers. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"bass": 3, "loudness": false}' $BASE/speakers/RINCON_DEMO_A/eq

# a soundbar with a sub and surrounds
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"sub_gain": -3, "surround_tv": 2, "surround_music": 5}' $BASE/speakers/RINCON_DEMO_A/eq
```

Response: `204`, no body.

Errors:

- `400 invalid_request`:
  - none of the fields was sent (`"eq needs bass, treble, loudness, sub_gain, surround_tv or surround_music"`);
  - the speaker does not support EQ (`eq_supported` is `false` in the state);
  - `sub_gain` sent to a speaker without a sub (`"Living Room has no sub"`);
  - `surround_tv` or `surround_music` sent to a speaker without surround speakers
    (`"Living Room has no surround speakers"`).
- `404 not_found`: unknown speaker.
- `422`: `bass` or `treble` outside -10 to 10, or `sub_gain`, `surround_tv` or `surround_music` outside -15 to 15.
- `502 speaker_error`.

### POST /api/v1/speakers/{speaker_id}/ungroup

Take a speaker out of its group. It becomes a group of its own.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `speaker_id` | string (path) | yes | Speaker id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/speakers/RINCON_DEMO_B/ungroup
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

## Groups and playback

A group id is its coordinator's speaker id.

### PUT /api/v1/groups

Set the membership of a group. The listed speakers end up together, led by `coordinator_id`; speakers that were in the coordinator's old group but are not listed are dropped from it. If the old leader is left out, the music is handed to the new coordinator rather than the group breaking up.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `coordinator_id` | string (body) | yes | Speaker that will lead the group. |
| `member_ids` | string[] (body) | yes | The other speakers. The coordinator may be listed; it is ignored. An empty list makes the coordinator a group of its own. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"coordinator_id": "RINCON_DEMO_A", "member_ids": ["RINCON_DEMO_B"]}' $BASE/groups
```

```json
{"group_id": "RINCON_DEMO_A"}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `group_id` | string | The id of the resulting group (the coordinator's id). |

Errors: `404 not_found` (a speaker id is unknown), `422` (a missing field), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/play

Start or resume playback.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/play
```

Response: `204`, no body.

Errors: `404 not_found` (unknown group), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/pause

Pause playback.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/pause
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/next

Skip to the next track in the queue.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/next
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/previous

Go back to the previous track.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/previous
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/seek

Jump to a position in the current track.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `position_s` | integer (body) | yes | Seconds from the start, 0 or more. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"position_s": 42}' $BASE/groups/RINCON_DEMO_A/seek
```

Response: `204`, no body.

Errors: `404 not_found`, `422` (negative `position_s`), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/volume

Set the volume of every speaker in the group to the same value.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `volume` | integer (body) | yes | 0-100. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"volume": 30}' $BASE/groups/RINCON_DEMO_A/volume
```

Response: `204`, no body.

Errors: `404 not_found`, `422` (volume outside 0-100), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/play-mode

Set shuffle and repeat. Send either or both; a field you leave out stays as it is.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `shuffle` | boolean (body) | no | Shuffle on or off. |
| `repeat` | string (body) | no | `off`, `all` or `one`. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"shuffle": true, "repeat": "all"}' $BASE/groups/RINCON_DEMO_A/play-mode
```

Response: `204`, no body.

Errors: `404 not_found`, `422` (`repeat` is not one of the three values), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/crossfade

Turn crossfade on or off.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `on` | boolean (body) | yes | `true` for crossfade. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"on": true}' $BASE/groups/RINCON_DEMO_A/crossfade
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/sleep-timer

Set or clear the sleep timer. The speakers pause when it runs out.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `minutes` | integer or null (body) | yes | 1 to 1439. `0` or `null` clears the timer. The field must be present. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"minutes": 30}' $BASE/groups/RINCON_DEMO_A/sleep-timer
```

Response: `204`, no body. The group's `sleep_timer_s` in the state becomes `1800`.

Errors: `404 not_found`, `422` (`minutes` missing, negative or above 1439), `502 speaker_error`.

## Queue

The queue is the Sonos queue of the group's coordinator. RoomEncore reads and edits it on the speakers and keeps no copy. Positions are 0-based. Whenever the queue changes, the group's `queue_version` goes up and the WebSocket sends a `queue_changed` message. Changes made outside RoomEncore arrive about half a second later, and speaker notices about a queue that is still empty are ignored.

### GET /api/v1/groups/{group_id}/queue

List the queue, a page at a time.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `offset` | integer (query) | no | First position to return. Default `0`, minimum 0. |
| `limit` | integer (query) | no | Page size. Default `100`, 1 to 500. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/groups/RINCON_DEMO_A/queue?offset=0&limit=1"
```

```json
{
  "items": [
    {"position": 0,
     "track": {"title": "Track 1", "artist": "Fake Artist", "album": null, "art_url": null,
               "duration_s": 180, "uri": "demo:x1", "service": null,
               "raw_ref": "sonos:raw:ZGVtbzp4MQ=="}}
  ],
  "total": 2,
  "queue_version": 2
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `items` | object[] | The page. Each has `position` and a `track` (fields as in the [state](#get-apiv1state), with `ref` or `raw_ref`). |
| `total` | integer | Length of the whole queue. |
| `queue_version` | integer | The group's queue version when read. |

Errors: `404 not_found`, `422` (`offset` or `limit` out of range), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/queue

Add a Sonos URI to the queue. The speakers do the work in the background, so the response is `202` before the track is queued. A failure then arrives on the WebSocket as `{"type": "error", "group_id": ..., "error": <code>, "detail": ...}`.

For anything from a music provider, prefer [`POST /groups/{group_id}/queue/items`](#post-apiv1groupsgroup_idqueueitems), which takes a ref.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `uri` | string (body) | yes | The Sonos URI, at least one character. |
| `metadata` | string or null (body) | no | The DIDL-Lite metadata that goes with the URI. |
| `mode` | string (body) | yes | `play_now`, `next`, `end` or `replace`, see below. |

Modes:

| Mode | Effect |
| --- | --- |
| `play_now` | Insert after the current track and start playing it. |
| `next` | Insert after the current track. |
| `end` | Append to the end. |
| `replace` | Replace the queue with this and play it. It is added before the old tracks are removed, so a refused item leaves the queue as it was. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"uri": "x-sonos-spotify:spotify%3atrack%3a123", "mode": "end"}' \
  $BASE/groups/RINCON_DEMO_A/queue
```

```json
{"accepted": true}
```

Errors: `404 not_found` is not returned here, because the call returns before the speakers are asked. `422` (missing `uri` or `mode`, unknown `mode`). Later failures (unknown group, a radio stream queued with a mode other than `play_now`, an unreachable speaker) arrive as WebSocket `error` messages with codes `not_found`, `invalid_request` or `speaker_error`.

### POST /api/v1/groups/{group_id}/queue/items

Play or queue an item by its ref (see [Music](#music)). The ref is checked straight away, so a bad ref fails here; the speaker work then runs in the background, as for the route above.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `ref` | string (body) | yes | `provider:kind:id`, 1 to 500 characters. |
| `mode` | string (body) | no | `play_now` (default), `next`, `end` or `replace`. Same meanings as above. A station always plays now. |
| `context` | string or null (body) | no | A ref for the album or playlist `ref` belongs to, up to 500 characters. With `play_now` or `replace`, the whole container is queued and playback jumps to the item. With `next` or `end` it is ignored, and for a podcast episode (which plays on its own) it is always ignored. |
| `start` | integer or null (body) | no | 0-based index of the track to start from inside the context. Needs `context`. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ref": "spotify:track:abc", "mode": "play_now", "context": "spotify:album:xyz", "start": 3}' \
  $BASE/groups/RINCON_DEMO_A/queue/items
```

```json
{"accepted": true}
```

Errors:

- `400 invalid_request`: `ref` or `context` is not a valid ref (`"bad ref: 'bad'"`), or `start` was sent without `context`.
- `400 not_supported`: the provider cannot play this item.
- `409 provider_not_connected`, `409 provider_auth_expired`, `409 needs_link`: the ref's provider is not usable.
- `422`: `ref` empty or too long, `start` negative, unknown `mode`.
- Later, on the WebSocket: `error` messages for failures at the speaker.

A podcast episode from an added service played with `play_now` becomes the group's source instead of a queue entry: the queue is left alone, [resume](#post-apiv1groupsgroup_idqueueresume) goes back to it. The same holds for the plain queue route, scenes and automations. If the service can't say whether an item is an episode, scenes and automations keep the queue. `next`, `end` and `replace` use the queue as for music.

Some speakers refuse an added service's Sonos address (UPnP 402, 714 or 800). With `play_now`, a station, episode or song is then played from the stream address the service gives, asked for each time, again as the source (queue untouched). `track.uri` in the state stays the item's ordinary uri: the stream address can name the listener and is never sent to clients or logged, and never stored; only a hash of it is kept on disk, so the item is still recognised after a server restart. Such items cannot be queued: `next`, `end` or `replace` then fail with a WebSocket `error` of code `not_supported` ("this service's items can only be played now, not queued").

### POST /api/v1/groups/{group_id}/radio

Start Radio from a song. What it does depends on the song's service:

| Song | Radio |
| --- | --- |
| Spotify | The queue is filled with the song and up to 49 similar ones, answered by the account linked in the Sonos app (below). |
| Apple Music catalogue | Apple's station for the song is played at once. It is endless and has no visible queue; the queue, shuffle and repeat are left as they are. No Apple Music sign-in is needed in RoomEncore, but Apple Music must be linked in the Sonos app and one Apple Music song or station saved as a Sonos favourite (or recently played), which is how RoomEncore finds the account. |

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `ref` | string (body) | yes | The seed track's ref, 1 to 500 characters. |

What happens to the queue with a Spotify song:

| The group is | Effect |
| --- | --- |
| Playing or paused on this song from the queue | The song keeps playing. The radio is added, then the songs that were after it are removed. Earlier songs stay. |
| Anything else (another song, TV, a station, stopped, empty queue) | The queue is cleared, the song is added and played at once, then its radio is added after it. |

For Spotify, shuffle is turned off in both cases, and repeat "one" is turned off (repeat "all" is left as it is). The radio never lists the song twice. Several requests for one group are carried out one at a time.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ref": "spotify:track:spotify:track:abc"}' \
  $BASE/groups/RINCON_DEMO_A/radio
```

```json
{"accepted": true}
```

The radio is looked up before the response, so these errors leave the speakers untouched:

- `400 invalid_request`: bad ref.
- `400 not_supported`: not a Spotify or Apple Music catalogue song (Apple library-only songs, `apple:track:i.…`, have no radio), the song has no radio, or Apple Music is not linked in the Sonos app.
- `404 not_found`: Apple has no such song in the storefront.
- `409 provider_not_connected`: the provider is not connected (never for Apple Music).
- `409 provider_auth_expired`: the Spotify link in the Sonos app is missing or needs relinking, or the Apple Music sign-in has expired.
- `422`: `ref` missing, empty or too long.
- `502 service_error`, `503 busy`.

The speaker work then runs in the background. Failures (unknown group `not_found`, `speaker_error`) arrive as WebSocket `error` messages. A failure part way can leave the queue partly filled: if the song was already playing, the old upcoming songs are kept (with any radio songs added so far after them); otherwise the song itself keeps playing once it has started.

### DELETE /api/v1/groups/{group_id}/queue

Empty the queue. Playback stops.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/queue
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### DELETE /api/v1/groups/{group_id}/queue/{position}

Remove one item. Later items move up by one.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `position` | integer (path) | yes | 0-based position. |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/queue/3
```

Response: `204`, no body.

Errors: `400 invalid_request` (`"position 9 out of range (queue has 0)"`), `404 not_found`, `422` (`position` is not an integer), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/queue/move

Move an item to another position.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `from_position` | integer (body) | yes | 0-based position of the item to move. |
| `to_position` | integer (body) | yes | 0-based position it should end up at. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"from_position": 4, "to_position": 0}' $BASE/groups/RINCON_DEMO_A/queue/move
```

Response: `204`, no body.

Errors: `400 invalid_request` (either position out of range), `404 not_found`, `422` (negative or missing position), `502 speaker_error`.

### POST /api/v1/groups/{group_id}/queue/clear-played

Remove the songs before the one that is playing, so the queue starts at the current song. The current song keeps playing. Does nothing when the queue isn't playing (a station or episode is on), or when nothing has been played yet.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/queue/clear-played
```

Response: `204`, no body. Sends `queue_changed`.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/queue/resume

Go back to the queue while a station or podcast episode plays outside it: attaches the queue that was playing before (another app's private queue too) and plays the track it was on (the group's `resume_position`), or the last track if the queue has become shorter. Starts at the first track when nothing is remembered; if that queue is gone, the ordinary Sonos queue is used. While a queue is already playing it does nothing.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/queue/resume
```

Response: `204`, no body.

Errors: `400 invalid_request` (the queue is empty), `404 not_found`, `502 speaker_error`.

### POST /api/v1/groups/{group_id}/queue/{position}/play

Jump to an item in the queue and play it.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (path) | yes | Group id. |
| `position` | integer (path) | yes | 0-based position. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/groups/RINCON_DEMO_A/queue/2/play
```

Response: `204`, no body.

Errors: `400 invalid_request` (position out of range), `404 not_found`, `422`, `502 speaker_error`.

## Search

Search runs against every connected provider that can search, in parallel, each with a timeout of 2.5 seconds. One slow or failing provider does not sink the others: it shows up as its own group with a `status` other than `ok`. Identical queries are cached for 60 seconds per provider. Providers that are not connected are left out.

### GET /api/v1/search

Search all providers.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `q` | string (query) | yes | Search text, 1 to 200 characters. |
| `kinds` | string (query) | no | Comma-separated kinds: `track`, `album`, `artist`, `playlist`, `station`, `shelf`. Default `track,album,artist,playlist,station,shelf`. Only [added services](#get-apiv1musiccatalog) return `shelf` (folders); other providers ignore it. |
| `providers` | string (query) | no | Comma-separated provider ids to search, for example `spotify,apple`. Default: all. |
| `limit` | integer (query) | no | Items per kind per provider. Default `10`, 1 to 50. Spotify through your developer app returns at most 10 per page (Spotify's own cap); use `next` for more. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/search?q=radiohead&kinds=track,album&limit=5"
```

```json
{
  "groups": [
    {
      "provider": "fake",
      "name": "Fake",
      "status": "ok",
      "sections": {
        "track": [
          {"ref": "fake:track:t1", "kind": "track", "title": "Track 1",
           "subtitle": "Fake Artist", "art_url": null, "duration_s": 180, "playable": true,
           "browsable": false, "editable": false, "provider": "fake"}
        ],
        "album": [
          {"ref": "fake:album:a1", "kind": "album", "title": "Album 1",
           "subtitle": "Fake Artist", "art_url": null, "duration_s": null, "playable": true,
           "browsable": true, "editable": false, "provider": "fake"}
        ]
      },
      "next": {}
    }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `groups` | object[] | One per searched provider, in provider order. |
| `groups[].provider` | string | Provider id. |
| `groups[].name` | string | Display name. |
| `groups[].status` | string | `ok`, `needs_reconnect` (the provider's status is anything but `connected`, for example an expired sign-in), `timeout` or `error`. Any other status has empty `sections`. |
| `groups[].sections` | object | Items by kind, in the order `station`, `shelf`, `track`, `album`, `artist`, `playlist`. |
| `groups[].next` | object | For each kind with more results, a cursor to pass to [`/search/more`](#get-apiv1searchmore). |

Item:

| Field | Type | Meaning |
| --- | --- | --- |
| `ref` | string | `provider:kind:id`. Pass it to the queue, playlist and library routes. |
| `kind` | string | `track`, `album`, `artist`, `playlist`, `station` or `shelf`. |
| `title` | string | |
| `subtitle` | string or null | Usually the artist. |
| `art_url` | string or null | |
| `duration_s` | integer or null | Tracks only. |
| `description` | string | A podcast episode's summary, from added services that send one. Left out otherwise. |
| `published` | string or null | A podcast episode's release date, ISO 8601 (`2026-01-02` or `2026-01-02T03:04:05Z`), from added services. Where a list does not send it, the server looks it up per episode for up to 2 seconds; `null` if unknown, on anything but a track, and for placeholder dates before 1900. |
| `playable` | boolean | Can be sent to the queue. |
| `browsable` | boolean | Has children, see `GET /music/items/{ref}/children`. Albums are browsable, Spotify albums through the Sonos link included; playlists through the Sonos link are not. |
| `editable` | boolean | A playlist RoomEncore can edit. |
| `provider` | string | Provider id. |
| `entry_id` | string | Only on playlist entries; identifies one entry for removal. |
| `track_ref` | string | Only on Sonos favourites and Sonos playlist entries that are Spotify songs: the song's `spotify:track:...` ref, for [links](#get-apiv1musicitemsreflinks). |
| `album_ref` | string | Only on Sonos favourites that are Spotify albums, and only while Spotify is connected: the album's `spotify:album:...` ref, for [children](#get-apiv1musicitemsrefchildren). The favourite itself still plays by its own `ref`. Left out otherwise. |

A radio stream in `group.track`:

```json
{"title": "Song", "artist": "Band", "album": null, "art_url": "https://img.example/logo.png",
 "duration_s": null, "uri": "aac://https://stream.example/live", "service": null,
 "kind": "radio", "source": "Radio One"}
```

For an [added service](#get-apiv1musiccatalog):

- Tracks have `duration_s` when the service sends it, and podcast episodes its `description`.
- Each section lists exact title matches first, then titles starting with `q`, then titles containing it, then the rest, ignoring case. The order is applied before cutting to `limit`.
- Folders are in the `shelf` section; open one with [`children`](#get-apiv1musicitemsrefchildren). When one of the service's search categories finds only folders, at most 3, their contents are returned instead (one level down). A folder that is empty, fails or takes more than 1 second to open stays, and folders are not opened when `kinds` asks for none of `station`, `track`, `album` or `playlist`.
- `subtitle` is `null` when it would repeat the title.

```json
"sections": {
  "station": [{"ref": "s277:station:live:1", "kind": "station", "title": "News", "subtitle": null,
               "art_url": null, "duration_s": null, "playable": true, "browsable": false,
               "editable": false, "provider": "s277"}],
  "shelf": [{"ref": "s277:shelf:show:1", "kind": "shelf", "title": "News archive", "subtitle": null,
             "art_url": null, "duration_s": null, "playable": false, "browsable": true,
             "editable": false, "provider": "s277"}]
}
```

Errors: `400 invalid_request` (`"unknown kind: foo"`), `422` (`q` missing, empty or too long; `limit` out of range).

### GET /api/v1/search/more

Fetch the next page of one kind from one provider, using a cursor from a search result.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (query) | yes | Provider id, or a ref of that provider. |
| `kind` | string (query) | yes | One kind, for example `track`. |
| `q` | string (query) | yes | The same search text, 1 to 200 characters. |
| `cursor` | string (query) | no | The cursor from `groups[].next[kind]`. Leave out for the first page. |
| `limit` | integer (query) | no | Page size. Default `50`, 1 to 50. |

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "$BASE/search/more?provider=spotify&kind=track&q=radiohead&cursor=CURSOR"
```

```json
{
  "items": [
    {"ref": "spotify:track:abc", "kind": "track", "title": "Creep",
     "subtitle": "Radiohead", "art_url": null, "duration_s": 238, "playable": true,
     "browsable": false, "editable": false, "provider": "spotify"}
  ],
  "next": "CURSOR2"
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `items` | object[] | The page, items as above. |
| `next` | string or null | Cursor for the following page, `null` at the end. |

Errors:

- `400 invalid_request`: `kind` is a single unknown kind.
- `500`: pass exactly one kind. Several kinds (`track,album`), or an empty `kind`, are not validated and currently fail with a plain-text `500 Internal Server Error`.
- `400 not_supported`: the provider has no search, or cannot search that kind.
- `409 provider_not_connected`: the provider is not connected.
- `422`: `provider`, `kind` or `q` missing; `limit` out of range.

## Suggestions

### GET /api/v1/suggestions

Things you usually play around this time of day. RoomEncore scores plays from the last 90 days by how close they were to the current time (within two hours) and whether they fell on the same kind of day, weekday or weekend, with more weight on recent plays. An item needs plays on at least two different dates, and what is playing now is left out. It uses the time zone from [settings](#settings). With no history the list is empty.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `limit` | integer (query) | no | Most items to return. Default `10`, 1 to 50. |
| `speaker_id` | string (query) | no | Only count plays that included this speaker, and leave out what is playing in its group. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/suggestions?limit=5&speaker_id=RINCON_DEMO_A"
```

```json
{
  "items": [
    {"ref": "spotify:playlist:morning", "kind": "playlist", "title": "Morning Coffee",
     "subtitle": null, "art_url": null, "duration_s": null, "playable": true,
     "browsable": false, "editable": false, "provider": "spotify", "score": 1.842}
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `items` | object[] | Best first. Each is an item as in [search](#get-apiv1search) plus `score`. |
| `items[].score` | number | Fit to the current time, rounded to 3 decimals. Higher is better; only the order is meaningful. |

Errors: `422` (`limit` out of range).

## Music

The provider-based music routes. A music item is addressed by a **ref**, `provider:kind:id` (for example `spotify:album:abc`); the id part may itself contain colons. Provider ids are `apple`, `spotify` and `sonos`, plus `s<service id>` (for example `s277`) for each [added music service](#get-apiv1musiccatalog); their refs look like `s277:station:<item id>`. After a service is removed its refs give `409 provider_not_connected`. Use refs from [search](#get-apiv1search), the home shelves and the browse routes below. Item objects have the fields listed under [search](#get-apiv1search). A page of items is `{"items": [...], "next": <cursor or null>}`; pass `next` back as `cursor` to get the following page. Added services do not always say how many items there are: after a page of fewer than 50, the server asks for the following one and gives `next` only when it holds something new (`null` if that check fails or takes more than 2 seconds).

In the paths below a `{ref}` may contain `:` and `/`, so the examples leave it as is. A ref that is not `provider:kind:id` with a known kind gives `400 invalid_request` (`bad ref: 'x'`). A provider that is unknown or not connected gives `409 provider_not_connected`.

Apple Music works partly without sign-in: item, children, links, artist page, playing and Start Radio answer from Apple's catalogue for catalogue refs. Library refs (`i.`, `l.`, `p.`, `r.`) and everything about your library (search, library, shelves, playlists, save) still need the sign-in. The catalogue storefront is the signed-in account's, else the [country setting](#put-apiv1settingscountry), else the server's `ROOMENCORE_COUNTRY` or Home Assistant's country, else `us`.

The last five routes (`/music/search`, `/music/albums/...` and `/music/services/...`) belong to the first music implementation. They take no refs, and are kept for existing clients.

### GET /api/v1/music/providers

The providers, connected or not, so a client can show a Connect button.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/providers
```

```json
[
  {"id": "apple", "name": "Apple Music", "status": "connected",
   "capabilities": ["library", "playlist_edit", "recent", "save", "search"],
   "library_kinds": ["playlist", "album", "track"], "sonos_account": true},
  {"id": "sonos", "name": "Sonos", "status": "connected",
   "capabilities": ["library", "search"], "library_kinds": ["playlist"], "sonos_account": null}
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Provider id. |
| `name` | string | Display name. |
| `status` | string | `connected`, `needs_reconnect` (sign-in expired) or `not_connected`. |
| `capabilities` | string[] | Sorted subset of `library`, `playlist_edit`, `save`, `search`, `stations`, `recommendations`, `recent`, `links`. A route that needs a capability the provider lacks gives `400 not_supported`. `links` means [links](#get-apiv1musicitemsreflinks) and the [artist page](#get-apiv1musicartistsref) work; Spotify has it only while the Spotify account linked in the Sonos app is `connected`. Apple Music always has it, and while `not_connected` it is the only capability listed. |
| `library_kinds` | string[] | The kinds `GET /music/{provider}/library/{kind}` accepts. |
| `service_id` | integer | Only on [added services](#get-apiv1musiccatalog): the id in the Sonos catalogue. |
| `own_app` | boolean | Only on `spotify`: `true` while the user's own Spotify developer app is signed in and working (full feature set), `false` for the Sonos link or nothing. |
| `sonos_account` | boolean or null | Whether the matching service is linked in the Sonos app, so speakers can play it. `null` when that does not apply or the speakers could not be asked. |

Errors: none besides `401`.

### GET /api/v1/music/catalog

The services in the Sonos catalogue that can be added to RoomEncore, suggested ones first, then by name. Spotify and Apple Music are left out (they have their own providers), as are services with a sign-in RoomEncore cannot do (only no sign-in and link sign-in are offered). Sonos cannot say which services a household has added, so `suggested` marks those seen in your Sonos favourites or recently played.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/catalog
```

```json
[
  {"id": 254, "name": "TuneIn", "login": false, "added": false, "suggested": true},
  {"id": 303, "name": "Some Podcasts", "login": true, "added": false, "suggested": false}
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | integer | The service's id in the Sonos catalogue. |
| `name` | string | The service's name. |
| `login` | boolean | `true` when it needs a sign-in after adding. |
| `added` | boolean | `true` when it is already added. |
| `suggested` | boolean | `true` when it was seen in favourites or recently played. All `false` if no speaker could be asked. |

Errors: `502 speaker_error` (the service list could not be read from Sonos), `503 unavailable` (the server runs without speakers).

### POST /api/v1/music/catalog/{sid}

Add a service. It becomes a provider `s{sid}` in [providers](#get-apiv1musicproviders), and stays after a restart. A service without a sign-in is `connected` at once; the others are `not_connected` until you [connect](#post-apiv1musicaccountsproviderconnect) them. Adding one that is already added changes nothing. Sends `music_accounts_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sid` | integer (path) | yes | An `id` from [the catalogue](#get-apiv1musiccatalog). |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/music/catalog/254
```

Response: `201` with the provider row.

```json
{"id": "s254", "name": "TuneIn", "status": "connected", "capabilities": ["library", "search"],
 "library_kinds": ["browse"], "sonos_account": null, "service_id": 254}
```

Errors: `404 not_found` (`unknown music service: 1`), `422` (`sid` is not a number), `502 speaker_error`, `503 unavailable`.

### DELETE /api/v1/music/catalog/{sid}

Remove an added service and delete RoomEncore's sign-in for it. A link made in the Sonos app is left alone. Sends `music_accounts_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sid` | integer (path) | yes | The `service_id` of an added service. |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/music/catalog/254
```

Response: `204`, no body. Errors: `404 not_found` (`music service 254 is not added`), `422`, `503 unavailable`.

### GET /api/v1/music/home

The Home shelves, in the order of the [Home layout](#get-apiv1settingshome): play history shelves and each provider's own shelves, as the layout picks them.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/home
```

```json
{
  "shelves": [
    {"title": "Fake picks", "provider": "fake", "section": "suggestions",
     "items": [{"ref": "fake:album:a1", "kind": "album", "title": "Album 1",
                "subtitle": "Fake Artist", "art_url": null, "duration_s": null,
                "playable": true, "browsable": true, "editable": false, "provider": "fake"}]}
  ]
}
```

`shelves[].title` is the shelf's English label, `provider` the provider id (`roomencore` for the two local shelves, "Usually played now" and "Recently played", built from play history), `section` the layout kind it belongs to (`recent`, `suggestions`, `playlists`, `favourites` or `pins`) and `items` a list of items. One section can give more than one shelf (Apple Music's suggestions are a station and recommendations); a `playlists` or `favourites` section gives one shelf titled with the provider's name, such as "Sonos favourites". A failing history lookup is left out, and a provider that fails or takes more than 5 seconds is skipped, as is an empty shelf, so the call returns `200` with what it has.

In the two local shelves an album has `browsable: true` while its service is connected, and so does a playlist that can be listed (Sonos playlists, Apple Music, Spotify with the developer app; not Spotify through the Sonos link alone, nor a Sonos favourite). A played Sonos favourite stays `browsable: false` and carries `album_ref` when it is a Spotify album (see the item fields under [search](#get-apiv1search)), for example `{"ref": "sonos:album:fav:FV:2/1", "kind": "album", "browsable": false, "album_ref": "spotify:album:spotify:album:4LH4d3cOWNNsVw41Gqt2kv", "...": ""}`.

Spotify's `suggestions` section gives "Made for you" and "Your mixes", from the Spotify account linked in the Sonos app, so it needs that link even when the web API is signed in (the web API only gives `recent`). A custom [Home layout](#get-apiv1settingshome) shows them only if it includes `{"kind": "suggestions", "provider": "spotify"}`.

```json
{"title": "Made for you", "provider": "spotify", "section": "suggestions", "items": [
  {"ref": "spotify:playlist:spotify:playlist:37i9dQZEVXcDW", "kind": "playlist", "title": "Discover Weekly",
   "subtitle": "Spotify", "art_url": null, "duration_s": null, "playable": true, "browsable": false,
   "editable": false, "provider": "spotify"}]}
```

Errors: none besides `401`.

### GET /api/v1/music/{provider}/home

One service's own shelves, for its Library page in the web app. Every section that service has (recently played, suggestions, stations) comes back whatever the [Home layout](#get-apiv1settingshome) hides, and play-history shelves are not included.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | Provider id, such as `spotify`, `apple` or `sonos`. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/spotify/home
```

```json
{
  "shelves": [
    {"title": "Recently played on Spotify", "provider": "spotify", "section": "recent",
     "items": [{"ref": "spotify:track:aaa", "kind": "track", "title": "Song",
                "subtitle": "Artist", "art_url": null, "duration_s": 201,
                "playable": true, "browsable": false, "editable": false, "provider": "spotify"}]}
  ]
}
```

The shelf fields are the same as in [`/music/home`](#get-apiv1musichome). A service with no shelves of its own, one that fails, or one that takes more than 5 seconds gives `{"shelves": []}`, and empty shelves are left out.

Errors: `409 provider_not_connected` (unknown or not connected provider).

### GET /api/v1/music/{provider}/discover

Spotify's own browse shelves for the Discover page: Made for you, Your mixes, Popular playlists, Charts, New releases and Genres and moods. They come from the Spotify account linked in the Sonos app, so they come from that link even when the Spotify web API is signed in, and show only while it is `connected`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | Provider id, `spotify`. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/spotify/discover
```

```json
{
  "shelves": [
    {"title": "Charts", "provider": "spotify", "section": "discover",
     "items": [{"ref": "spotify:playlist:spotify:playlist:37i9dQZEVXbMDoHDwVN2tF", "kind": "playlist",
                "title": "Top 50 - Global", "subtitle": "Spotify", "art_url": null,
                "duration_s": null, "playable": true, "browsable": true, "editable": false,
                "provider": "spotify"}]}
  ]
}
```

The shelf shape is the same as in [`/music/{provider}/home`](#get-apiv1musicproviderhome); `section` is always `discover`. Refs from the Sonos link embed the full Spotify URI as their id, so they look like `spotify:playlist:spotify:playlist:<id>`. A "Genres and moods" shelf holds `shelf` items: open one with [`/music/items/{ref}/children`](#get-apiv1musicitemsrefchildren). A provider without Discover shelves, a Sonos Spotify link that is not connected, or a root menu that fails gives `{"shelves": []}`; a single menu that fails is left out of the others.

Errors: `409 provider_not_connected` (unknown or not connected provider), `409 provider_auth_expired` (the Sonos Spotify link needs relinking).

### GET /api/v1/music/items/{ref}

One item. Spotify albums and artists are looked up through the Spotify account linked in the Sonos app while it is connected, otherwise through the web API.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The item's ref. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/items/spotify:album:abc
```

```json
{"ref": "spotify:album:abc", "kind": "album", "title": "Kind of Blue",
 "subtitle": "Miles Davis", "art_url": null, "duration_s": null, "playable": true,
 "browsable": true, "editable": false, "provider": "spotify"}
```

Errors: `400 invalid_request` (bad ref), `400 not_supported`, `409 provider_not_connected`, `409 provider_auth_expired`, `409 needs_link`, `502 service_error`, `503 busy`.

### GET /api/v1/music/items/{ref}/children

The items inside an item: an album's tracks, a playlist's entries, an artist's albums. For Spotify, album tracks come from the Spotify account linked in the Sonos app while it is connected. A Spotify artist's albums come from the web API only when that link is not connected; with it, a Spotify artist ref gives `400 not_supported` here, so use the [artist page](#get-apiv1musicartistsref). Playlist entries carry an `entry_id` for [removing](#delete-apiv1musicplaylistsrefitems) and [reordering](#put-apiv1musicplaylistsreforder). `shelf` refs (the Genres and moods tiles on [Discover](#get-apiv1musicproviderdiscover)) are accepted too and always browse the Sonos-linked Spotify, even when the Spotify web API is signed in.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The parent item's ref. |
| `cursor` | string (query) | no | `next` from the previous page. Leave out for the first page. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/items/fake:playlist:p1/children
```

```json
{
  "items": [
    {"ref": "fake:track:t1", "kind": "track", "title": "Track 1", "subtitle": "Fake Artist",
     "art_url": null, "duration_s": 180, "playable": true, "browsable": false,
     "editable": false, "provider": "fake", "entry_id": "e1"}
  ],
  "next": null
}
```

Errors: as for [`GET /music/items/{ref}`](#get-apiv1musicitemsref).

### GET /api/v1/music/items/{ref}/links

The album and artist of a song, for "View album" and "View artist". Spotify answers from the account linked in the Sonos app, also when the web API is signed in. A song with several artists gives the first one Spotify names.

Apple Music songs answer from Apple's catalogue, signed in or not, with the song's first album and first artist. Their refs look like `apple:album:1440857781`:

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/items/apple:track:1440857786/links
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | A track's ref. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/items/spotify:track:spotify:track:abc/links
```

```json
{
  "album": {"ref": "spotify:album:spotify:album:def", "kind": "album", "title": "25",
            "subtitle": "Adele", "art_url": null, "duration_s": null, "playable": true,
            "browsable": true, "editable": false, "provider": "spotify"},
  "artist": {"ref": "spotify:artist:spotify:artist:ghi", "kind": "artist", "title": "Adele",
             "subtitle": null, "art_url": null, "duration_s": null, "playable": false,
             "browsable": true, "editable": false, "provider": "spotify"}
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `album` | item or null | The song's album; open it with [`children`](#get-apiv1musicitemsrefchildren). `null` when Spotify names none. |
| `artist` | item or null | The song's artist; open it with the [artist page](#get-apiv1musicartistsref). `null` when Spotify names none. |

Errors:

- `400 invalid_request`: bad ref.
- `400 not_supported`: the provider has no links (Sonos), the ref is not a track, or it is an Apple library-only song (`apple:track:i.…`).
- `404 not_found`: Apple Music has no such id in this storefront.
- `409 provider_not_connected`: the provider is not connected.
- `409 provider_auth_expired`: the Spotify link in the Sonos app is missing or needs relinking, or the Apple Music sign-in has expired.
- `502 service_error`, `503 busy`.

### GET /api/v1/music/artists/{ref}

An artist page: the artist, up to 10 top songs and up to 200 releases. Spotify answers from the account linked in the Sonos app. With the web API also signed in, releases are split into `Singles` and `Albums` (up to 200 of each).

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | An artist's ref. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/artists/spotify:artist:spotify:artist:ghi
```

```json
{
  "artist": {"ref": "spotify:artist:spotify:artist:ghi", "kind": "artist", "title": "Adele",
             "subtitle": null, "art_url": null, "duration_s": null, "playable": false,
             "browsable": true, "editable": false, "provider": "spotify"},
  "top": [{"ref": "spotify:track:spotify:track:abc", "kind": "track", "title": "Hello",
           "subtitle": "Adele", "art_url": null, "duration_s": null, "playable": true,
           "browsable": false, "editable": false, "provider": "spotify"}],
  "sections": [
    {"title": "Albums and singles", "items": [
      {"ref": "spotify:album:spotify:album:def", "kind": "album", "title": "25",
       "subtitle": "Adele", "art_url": null, "duration_s": null, "playable": true,
       "browsable": true, "editable": false, "provider": "spotify"}]}
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `artist` | item | The header. `art_url` is `null` when no picture of this artist is found; `title` is empty for an artist with no top songs or releases. |
| `top` | item[] | Top songs, may be empty. |
| `sections` | object[] | Releases. `Singles` then `Albums` with the web API; one `Albums and singles` section without it, or when its lookup fails or finds nothing. Empty sections are left out, so the list may be empty. |
| `sections[].title` | string | `Singles`, `Albums` or `Albums and singles`. |
| `sections[].items` | item[] | Albums; open one with [`children`](#get-apiv1musicitemsrefchildren). |

Apple Music artists answer from Apple's catalogue, signed in or not: the artist with its picture, up to 10 top songs, and the sections `Singles` and `Albums` (up to 100 of each; an empty section is left out).

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/artists/apple:artist:909253
```

Errors: as for [links](#get-apiv1musicitemsreflinks), with `400 not_supported` when the ref is not an artist or is an Apple library artist (`apple:artist:r.…`). A failing Spotify web API never gives an error here.

### GET /api/v1/music/{provider}/library/{kind}

The signed-in user's saved items of one kind.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | Provider id. |
| `kind` | string (path) | yes | One of the provider's `library_kinds`, for example `playlist`, `album` or `track`. |
| `cursor` | string (query) | no | `next` from the previous page. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/apple/library/playlist
```

Response: a page, `{"items": [...], "next": ...}`, as for children.

Spotify has the kinds `playlists`, `albums` and `tracks` (liked songs) whichever way it is connected. With your own developer app they come from the Spotify Web API. With only the Sonos link they come from browsing the service through Sonos: the library folders are found by name, a kind with no matching folder is an empty page, `next` is the next index as a string (pages of 50) and only items with a Spotify URI are listed. The refs are the same either way, so items play the same.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/spotify/library/playlists
```

```json
{
  "items": [
    {"ref": "spotify:playlist:spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "kind": "playlist",
     "title": "Today's Top Hits", "subtitle": null, "art_url": "https://i.scdn.co/image/ab67",
     "duration_s": null, "playable": true, "browsable": false, "editable": false,
     "provider": "spotify", "entry_id": null}
  ],
  "next": "50"
}
```

Errors: `400 invalid_request` (a cursor that is not one this route gave), `400 not_supported` (the provider has no library, or none of that kind: `"Fake has no artist library"`), `409 provider_not_connected`, `409 provider_auth_expired`, `502 service_error`, `503 busy`.

### PUT /api/v1/music/library/{ref}

Save an item (album, playlist, track...) to the user's library.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The item to save. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" $BASE/music/library/spotify:album:abc
```

Response: `204`, no body.

Errors: `400 invalid_request` (bad ref), `400 not_supported` (the provider cannot save), `409 provider_not_connected`, `409 provider_auth_expired`, `502 service_error`, `503 busy`.

### DELETE /api/v1/music/library/{ref}

Remove an item from the user's library. Same parameters and errors as [`PUT /music/library/{ref}`](#put-apiv1musiclibraryref).

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/music/library/spotify:album:abc
```

Response: `204`, no body.

### POST /api/v1/music/{provider}/playlists

Create an empty playlist.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | Provider id. It must have the `playlist_edit` capability. |
| `name` | string (body) | yes | 1 to 200 characters. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Road trip"}' $BASE/music/spotify/playlists
```

Response: `201` with the new playlist as an item.

```json
{"ref": "spotify:playlist:xyz", "kind": "playlist", "title": "Road trip", "subtitle": null,
 "art_url": null, "duration_s": null, "playable": true, "browsable": true, "editable": true,
 "provider": "spotify"}
```

Errors: `400 not_supported`, `409 provider_not_connected`, `409 provider_auth_expired`, `422` (name missing, empty or too long), `502 service_error`, `503 busy`.

### POST /api/v1/music/playlists/{ref}/items

Add tracks to a playlist. A track already in the playlist is still added; it is reported in `duplicates` so the client can warn.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The playlist's ref. |
| `refs` | string[] (body) | yes | Track refs to add, 1 to 1000. |
| `position` | integer or null (body) | no | 0-based position to insert at, 0 or more. Leave out to append. A position past the end appends. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"refs": ["spotify:track:abc"], "position": 0}' \
  $BASE/music/playlists/spotify:playlist:xyz/items
```

```json
{"duplicates": ["spotify:track:abc"]}
```

`duplicates` lists the refs from the request that were in the playlist already, in request order, without repeats; it is empty if there are none. The server then sends a `playlist_changed` WebSocket message.

A station ref is refused with `400 not_supported` before anything is added, so none of the refs in the request are added. Stations can be played but not put in a playlist.

Errors: `400 invalid_request` (a bad ref), `400 not_supported` (a station), `403 not_editable` (not a playlist, or not one RoomEncore can edit), `409 provider_not_connected`, `409 provider_auth_expired`, `422` (empty `refs`, more than 1000, negative `position`), `502 service_error`, `503 busy`.

### DELETE /api/v1/music/playlists/{ref}/items

Remove entries from a playlist. The request has a JSON body even though it is a `DELETE`.

Entries are checked against the playlist as it is now. Anything that does not match, or an entry id that appears on more than one row, is refused rather than guessed at.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The playlist's ref. |
| `entries` | string[] (body) | yes | `entry_id`s from [`children`](#get-apiv1musicitemsrefchildren), 1 to 1000. |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"entries": ["e2"]}' $BASE/music/playlists/fake:playlist:p1/items
```

Response: `204`, no body. A `playlist_changed` WebSocket message follows.

Errors: `403 not_editable`, `409 playlist_changed` (the playlist is not as the client saw it; reload and retry), `409 provider_not_connected`, `409 provider_auth_expired`, `422`, `502 service_error`, `503 busy`.

### PUT /api/v1/music/playlists/{ref}/order

Set a playlist's order.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The playlist's ref. |
| `entries` | string[] (body) | yes | Every `entry_id` of the playlist, exactly once, in the new order. 1 to 1000. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"entries": ["e2", "e1", "e3"]}' $BASE/music/playlists/fake:playlist:p1/order
```

Response: `204`, no body. A `playlist_changed` WebSocket message follows.

Errors: `403 not_editable`, `409 playlist_changed` (the list of entries does not match the playlist now), `409 provider_not_connected`, `409 provider_auth_expired`, `422`, `502 service_error`, `503 busy`.

### PATCH /api/v1/music/playlists/{ref}

Rename a playlist.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (path) | yes | The playlist's ref. |
| `name` | string (body) | yes | New name, 1 to 200 characters. |

```bash
curl -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Road trip 2"}' $BASE/music/playlists/spotify:playlist:xyz
```

Response: `204`, no body. A `playlist_changed` WebSocket message follows.

Errors: `403 not_editable`, `409 provider_not_connected`, `409 provider_auth_expired`, `422`, `502 service_error`, `503 busy`.

### DELETE /api/v1/music/playlists/{ref}

Delete a playlist.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/music/playlists/spotify:playlist:xyz
```

Response: `204`, no body. A `playlist_changed` WebSocket message follows. Errors: as for rename, without the `422` on the body.

### POST /api/v1/music/accounts/{provider}/connect

Start connecting a provider account. The flow differs by provider, so the body and the reply do too. The reply always has a `step` that says what the client does next.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | `apple`, `spotify`, `sonos` or an [added service](#get-apiv1musiccatalog) such as `s303`. Anything else is `404 not_found` (`unknown provider: x`). |
| body | object | yes | A JSON object. Contents depend on the provider, below. A body that is not a JSON object gives `400 invalid_request` (`body must be a JSON object`). It is read raw, so a rejected paste is never echoed back in an error. |

| Provider | Body | Reply |
| --- | --- | --- |
| `apple` | `{"user_token": "<Music User Token>"}` | `{"step": "done", "storefront": "us"}`. Finished in one call. A token Apple does not accept gives `400 invalid_request`. |
| `spotify` with `client_id` | `{"client_id": "<your Spotify app's client id>"}` | `{"step": "paste_url", "url": "https://accounts.spotify.com/authorize?..."}`. Open the URL, sign in, then send the address the browser ends up on to [`complete`](#post-apiv1musicaccountsprovidercomplete). |
| `spotify` without `client_id` | `{}` | `{"step": "open_url", "url": "<Sonos link URL>"}`. Open it to link Spotify through Sonos (search only), then call `complete` with `{}`. |
| `sonos` | | `400 not_supported`: nothing to connect. |
| `s...` (added service) | `{}` | `{"step": "open_url", "url": "<sign-in URL>"}`. Sign in there, then call `complete` with `{}`. A service without a sign-in replies `{"step": "done"}`. `502 service_error` when the service does not answer. |

Spotify with `client_id` also takes these optional fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `mode` | string | `paste` (default) or `relay`. Anything else is `400 invalid_request`. |
| `origin` | string | Required for `relay`: the `http` or `https` address of the web app, where the relay page sends the browser back. Not used by the server. |

`paste` uses the redirect address `http://127.0.0.1:8585/callback`. `relay` uses `https://erlendlarsen.github.io/RoomEncore/spotify-callback/`, which forwards to `<origin>/spotify-callback`; the web app then calls [`finish`](#post-apiv1musicspotifyfinish). Save the address for the mode you use in the Spotify app (the relay address once relay sign-in is available; the paste address otherwise). Either mode can also be completed with [`complete`](#post-apiv1musicaccountsprovidercomplete). Only one sign-in is open at a time; starting another replaces it.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"client_id": "0123abcd"}' $BASE/music/accounts/spotify/connect
```

```json
{"step": "paste_url", "url": "https://accounts.spotify.com/authorize?client_id=0123abcd&..."}
```

Errors: `400 invalid_request` (not a JSON object; `client_id` or `user_token` missing; `mode` not `relay` or `paste`; `origin` missing or not http(s) for `relay`; Apple rejects the token), `400 not_supported`, `404 not_found` (unknown provider), `502 speaker_error` (the Sonos link could not be started), `502 service_error` or `503 busy` (the service could not be reached).

### POST /api/v1/music/accounts/{provider}/complete

Finish connecting. Same path and body rules as [`connect`](#post-apiv1musicaccountsproviderconnect).

| Provider | Body | Reply |
| --- | --- | --- |
| `spotify` (after `paste_url`) | `{"redirect_url": "<the full address the browser ended up on>"}` | `{"step": "done"}` |
| `spotify` (after `open_url`) | `{}` | `{"step": "done"}` |
| `apple`, `sonos` | | `400 not_supported`: `apple` finishes in `connect`. |
| `s...` (added service) | `{}` | `{"step": "done"}`. `400 invalid_request` when the sign-in is not finished. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"redirect_url": "http://127.0.0.1:8888/callback?code=AQD...&state=xyz"}' \
  $BASE/music/accounts/spotify/complete
```

```json
{"step": "done"}
```

On `done` the server sends a `music_accounts_changed` WebSocket message.

Errors: `400 invalid_request` (not a JSON object; no sign-in started; the address is not from this sign-in, was not approved or has no code; Spotify did not accept the sign-in, so check the client id; the Sonos link was not finished), `400 not_supported`, `404 not_found`, `502 service_error` (Spotify unreachable).

### POST /api/v1/music/spotify/finish

Finish a Spotify relay sign-in. **No bearer token**: the pending sign-in's random `state` authorises it. One attempt is open at a time, single use, and expires after 10 minutes. A wrong `state` is refused and leaves the real attempt open.

| Field | Type | Notes |
| --- | --- | --- |
| `redirect_url` | string | The full address the relay page forwarded the browser to. |

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"redirect_url": "http://host:8080/spotify-callback?code=AQD...&state=xyz"}' \
  $BASE/music/spotify/finish
```

```json
{"step": "done"}
```

On `done` the server sends a `music_accounts_changed` WebSocket message.

Errors: `400 invalid_request` (not a JSON object; no sign-in started or it expired; the address is not from this sign-in, was not approved or has no code; Spotify did not accept the sign-in), `502 service_error` (Spotify unreachable).

### DELETE /api/v1/music/accounts/{provider}

Disconnect a provider: RoomEncore's stored sign-in is deleted. A Sonos-app link is left alone.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `provider` | string (path) | yes | Provider id. |
| `which` | string (query) | no | Reserved, ignored by the built-in providers. |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/music/accounts/spotify
```

Response: `204`, no body. A `music_accounts_changed` WebSocket message follows. Errors: `400 not_supported` (`sonos` has nothing to disconnect), `404 not_found` (unknown provider).

### GET /api/v1/music/search

The first music implementation's search, one section per service, without refs. Use [`GET /search`](#get-apiv1search) for new work. Items are Sonos media items, see [Library](#library). The Apple Music section uses the [country setting](#put-apiv1settingscountry), also when signed in.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `q` | string (query) | yes | Search text, 1 to 200 characters. |
| `kinds` | string (query) | no | Comma-separated: `track`, `album`, `playlist`, `favorite`, `station`. Default `track,album,playlist`. |
| `limit` | integer (query) | no | Default `20`, 1 to 50. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/music/search?q=demo&kinds=album"
```

```json
{"sections": [
  {"service": "Spotify",
   "items": [{"id": "demo-album", "title": "Demo Album", "subtitle": "Demo Artist",
              "art_url": null, "kind": "album", "service": "Spotify", "uri": "demo:demo-album",
              "metadata": null, "queueable": true}]},
  {"service": "Apple Music", "items": [], "error": "relink"}
]}
```

A section that failed has empty `items` and an `error`: `relink`, `busy`, `timeout` or `unavailable`.

Errors: `422` (`q` missing or too long, `limit` out of range, an unknown kind: here the body is `{"detail": "unknown kind"}`).

### GET /api/v1/music/albums/{service}/{album_id}

An album and its tracks, from the first music implementation.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `service` | string (path) | yes | The service's display name, for example `Spotify` or `Apple%20Music`. |
| `album_id` | string (path) | yes | The album's id, as in a search result's `id`. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/albums/Spotify/demo-album
```

```json
{"album": {"id": "demo-album", "title": "Demo Album", "subtitle": "Demo Artist",
           "art_url": null, "kind": "album", "service": "Spotify", "uri": "demo:demo-album",
           "metadata": null, "queueable": true},
 "tracks": [{"id": "demo-t1", "title": "Demo Track 1", "subtitle": "Demo Artist",
             "art_url": null, "kind": "track", "service": "Spotify", "uri": "demo:demo-t1",
             "metadata": null, "queueable": true}]}
```

Errors: `404 not_found` (unknown service or album), `409 needs_link`, `502 speaker_error` (the service could not be reached), `503 busy`.

### GET /api/v1/music/services

The services of the first music implementation and whether each is linked.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/music/services
```

```json
[{"name": "Apple Music", "kind": "catalogue", "linked": true},
 {"name": "Spotify", "kind": "smapi", "linked": false}]
```

`kind` is `smapi` for a service that is linked through Sonos (needs [`link`](#post-apiv1musicservicesnamelink)), `catalogue` for one that needs no linking (`linked` is then always `true`).

Errors: none besides `401`.

### POST /api/v1/music/services/{name}/link

Start linking a Sonos-linked service. Returns a URL to open.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string (path) | yes | The service's display name from [`/music/services`](#get-apiv1musicservices). |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/music/services/Spotify/link
```

```json
{"url": "https://link.example/code"}
```

Errors: `400 invalid_request` (`Apple Music does not need linking`), `404 not_found` (unknown service), `502 speaker_error` (the link could not be started).

### POST /api/v1/music/services/{name}/link/complete

Finish linking after the user has opened the URL from [`link`](#post-apiv1musicservicesnamelink).

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/music/services/Spotify/link/complete
```

```json
{"linked": true}
```

Errors: `400 invalid_request` (`Apple Music does not need linking`; or `link not pending or not finished yet`), `404 not_found` (unknown service), `502 speaker_error`.

## Library

Sonos favourites and Sonos playlists (the household's own, held by the speakers). These are plain Sonos items, without refs. For music-service playlists use [Music](#music).

A Sonos item:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Sonos item id. |
| `title` | string | |
| `subtitle` | string or null | |
| `art_url` | string or null | Often `http://<speaker>:1400/...`, which an https page cannot load; see [`GET /art`](#get-apiv1art). |
| `kind` | string | `favorite`, `playlist`, `station`, `album` or `track`. |
| `service` | string | Service name, for example `Sonos`. |
| `uri` | string | Sonos URI. |
| `metadata` | string or null | DIDL-Lite XML to send with `uri`. |
| `queueable` | boolean | `false` for radio stations and similar: they can only be played with the `play_now` mode. |
| `album_ref` | string | Only from `/library/favorites`, on a favourite that is a Spotify album while Spotify is connected: its `spotify:album:...` ref, for `GET /music/items/{ref}/children`. Left out otherwise. Play the favourite with `uri` and `metadata` as usual. |

### GET /api/v1/library/favorites

The Sonos favourites.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/library/favorites
```

```json
{"items": [{"id": "FV:2/1", "title": "Jazz FM", "subtitle": null,
            "art_url": "http://192.168.1.20:1400/getaa?s=1&u=x-sonosapi-radio%3ajazz",
            "kind": "favorite", "service": "Sonos", "uri": "x-sonosapi-radio:jazz",
            "metadata": "<DIDL-Lite/>", "queueable": false},
           {"id": "FV:2/2", "title": "Rumours", "subtitle": null, "art_url": null,
            "kind": "favorite", "service": "Sonos",
            "uri": "x-rincon-cpcontainer:1004206cspotify%3Aalbum%3A4LH4d3cOWNNsVw41Gqt2kv?sid=9&flags=8300&sn=1",
            "metadata": "<DIDL-Lite/>", "queueable": true,
            "album_ref": "spotify:album:spotify:album:4LH4d3cOWNNsVw41Gqt2kv"}]}
```

Errors: `502 speaker_error`, `503 unavailable` (no speaker backend).

### GET /api/v1/library/playlists

The Sonos playlists.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/library/playlists
```

```json
{"items": [{"id": "SQ:1", "title": "Road", "subtitle": null, "art_url": null,
            "kind": "playlist", "service": "Sonos", "uri": "SQ:1", "metadata": null,
            "queueable": true}]}
```

Errors: as for favourites.

### POST /api/v1/library/playlists

Create an empty Sonos playlist.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `title` | string (body) | yes | Not blank; surrounding spaces are trimmed. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title": "Road"}' $BASE/library/playlists
```

Response: `201`.

```json
{"id": "SQ:1"}
```

Errors: `422` (`title` missing or blank), `502 speaker_error`.

### GET /api/v1/library/playlists/{playlist_id}/items

The items of a Sonos playlist, one page at a time, as Sonos items.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `playlist_id` | string (path) | yes | The playlist's `id`, for example `SQ:1`. |
| `offset` | integer (query) | no | Index of the first item. Default `0`. |
| `limit` | integer (query) | no | Default `100`, 1 to 500. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/library/playlists/SQ:1/items?limit=50"
```

```json
{"items": [{"id": "SQ:1/0", "title": "Song", "subtitle": "Band", "art_url": null,
            "kind": "track", "service": "Sonos", "uri": "x-file-cifs://nas/song.mp3",
            "metadata": "<DIDL-Lite/>", "queueable": true}],
 "total": 1}
```

`total` is the playlist's full length, whatever `offset` and `limit` are.

Errors: `404 not_found` (unknown playlist), `422` (`offset` or `limit` out of range), `502 speaker_error`.

### POST /api/v1/library/playlists/{playlist_id}/items

Add one item to a Sonos playlist. Give either a `uri`, or a queue position to copy the item from.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `playlist_id` | string (path) | yes | The playlist's `id`. |
| `uri` | string (body) | one form | The Sonos URI to add, at least one character. |
| `metadata` | string or null (body) | no | DIDL-Lite for the `uri`. Only with `uri`. |
| `group_id` | string (body) | other form | Group whose queue to copy from. Use with `queue_position`. |
| `queue_position` | integer (body) | other form | 0-based queue position to copy, 0 or more. |

Send `uri` (with optional `metadata`), or both `group_id` and `queue_position`. Any other mix is a `422`.

A station (a radio stream such as `x-sonosapi-stream:`) is refused with `400 not_supported`, whichever form it came from. Episodes (`x-sonosapi-hls-static:`) are not stations and are added.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"group_id": "RINCON_DEMO_A", "queue_position": 2}' \
  $BASE/library/playlists/SQ:1/items
```

Response: `204`, no body.

Errors: `400 invalid_request` (`queue_position` past the end of the queue), `400 not_supported` (a station), `404 not_found` (unknown playlist or group), `422` (neither form, both forms, or half of the queue form), `502 speaker_error`.

## Media

### GET /api/v1/media

Favourites, playlists, recent plays and suggestions in one call, each ready to play. It is the same data as the Home Assistant action `roomencore.get_media` and the `custom:roomencore-media` card. The query, the two item shapes and the error rules are in [Media lists for dashboards](integration.md#media-lists-for-dashboards); they are not repeated here.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sections` | string (query) | no | Comma-separated: `favorites`, `playlists`, `recent`, `suggestions`. Default `favorites,playlists,recent`. |
| `limit` | integer (query) | no | Items per section. Default `12`, 1 to 50. |
| `speaker_id` | string (query) | no | Narrows `recent` and `suggestions` to plays that included this speaker. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/media?sections=favorites,recent&limit=6"
```

```json
{"sections": [
  {"id": "favorites", "title": "Favourites", "items": []},
  {"id": "recent", "title": "Recently played", "items": []}
]}
```

A section that fails or takes more than 5 seconds comes back as `{"id": ..., "title": ..., "items": [], "error": "unavailable"}` and does not fail the call.

Errors: `422` (an unknown section name, with a plain body `{"detail": "unknown section: foo"}`; `limit` out of range).

## Scenes

A scene saves a set of speakers with volumes, optionally a source and play settings. Playing a scene groups the speakers, sets the volumes and starts the source. An id is made from the name (`Evening` gives `evening`, a second one `evening-2`).

A scene:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Made by the server. |
| `name` | string | Not blank. |
| `speakers` | object[] | At least one. Each has `speaker_id` (string), `volume` (integer 0-100), and `bass`, `treble` (integers -10 to 10, or `null` to leave alone) and `loudness` (boolean or `null`). A speaker may appear once. |
| `coordinator_speaker_id` | string | The speaker that leads the group. It must be one of `speakers`. |
| `source` | object or null | What to play, or `null` to keep what is playing. See below. |
| `shuffle` | boolean | Default `false`. |
| `repeat` | string | `off` (default), `all` or `one`. |
| `crossfade` | boolean or null | `null` leaves it alone. |
| `sleep_timer_min` | integer or null | 1 to 1439 minutes. Set last, so the countdown starts when the scene has started. |

Source: the item fields from [Library](#library) (`id`, `title`, `kind`, `service`, `uri`, required; `subtitle`, `art_url`, `metadata`, `queueable` optional), with `kind` one of `favorite`, `playlist` or `station`. Any other kind is `400 invalid_request`. Speaker ids are not checked when a scene is saved; speakers that are missing or unavailable are skipped when it plays.

### GET /api/v1/scenes

All scenes, ordered by name.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/scenes
```

```json
[{"id": "evening", "name": "Evening",
  "speakers": [{"speaker_id": "RINCON_DEMO_A", "volume": 30, "bass": null, "treble": null,
             "loudness": null}],
  "coordinator_speaker_id": "RINCON_DEMO_A", "source": null, "shuffle": false,
  "repeat": "off", "crossfade": null, "sleep_timer_min": null}]
```

Errors: none besides `401`.

### POST /api/v1/scenes

Create a scene. The body is a scene without `id`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | |
| `speakers` | object[] | yes | |
| `coordinator_speaker_id` | string | yes | |
| `source` | object or null | no | |
| `shuffle` | boolean | no | Default `false`. |
| `repeat` | string | no | Default `off`. |
| `crossfade` | boolean or null | no | |
| `sleep_timer_min` | integer or null | no | |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Evening", "speakers": [{"speaker_id": "RINCON_DEMO_A", "volume": 30}],
       "coordinator_speaker_id": "RINCON_DEMO_A", "repeat": "all", "sleep_timer_min": 30}' \
  $BASE/scenes
```

Response: `201` with the scene, as in the list. A `scenes_changed` WebSocket message follows.

Errors: `400 invalid_request` (`scene name is empty`, `scene needs at least one speaker`, `volume must be 0-100`, `bass must be between -10 and 10`, `sleep timer must be 1-1439 minutes`, `scene lists a speaker twice`, `coordinator must be one of the scene speakers`, `scene source must be a favorite, playlist or station`), `422` (missing field, `repeat` not `off`, `all` or `one`).

### PUT /api/v1/scenes/{scene_id}

Replace a scene. The body is the same as for create, and every field is replaced: a field left out goes back to its default.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `scene_id` | string (path) | yes | |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Evening", "speakers": [{"speaker_id": "RINCON_DEMO_A", "volume": 25}],
       "coordinator_speaker_id": "RINCON_DEMO_A"}' $BASE/scenes/evening
```

Response: `200` with the scene. The id does not change when the name does. A `scenes_changed` WebSocket message follows.

Errors: `400 invalid_request` (as for create), `404 not_found` (`unknown scene x`), `422`.

### DELETE /api/v1/scenes/{scene_id}

Delete a scene.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/scenes/evening
```

Response: `204`, no body. A `scenes_changed` WebSocket message follows. Errors: `404 not_found`.

An automation that plays the deleted scene fails when it runs.

### POST /api/v1/scenes/{scene_id}/play

Play a scene. The response comes back at once and the speakers do the work in the background.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/scenes/evening/play
```

Response: `202`.

```json
{"accepted": true}
```

If playing fails (none of the speakers is available, a speaker cannot be reached), the failure arrives on the WebSocket as an [`error`](#error) message for the scene's coordinator group. Volume, EQ, crossfade and sleep timer failures are skipped without an error; the rest of the scene still plays.

Errors: `404 not_found` (unknown scene). Later failures arrive as WebSocket `error` messages.

## Automations

An automation is triggers (any one starts it), conditions (all must hold) and actions (run in order). The ids work like scene ids (`Morning` gives `morning`; `automation` if the name has no letters or digits).

An automation:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Made by the server. |
| `name` | string | Not blank. |
| `enabled` | boolean | Default `true`. A disabled automation never fires from a trigger; it can still be run by hand. |
| `cooldown_s` | integer | Seconds before a trigger can start it again. Default `60`, 0 or more. |
| `triggers` | object[] | Each has a `type` and that type's fields. May be empty (run by hand only). |
| `conditions` | object[] | Each has a `type` and fields. May be empty. |
| `actions` | object[] | At least one. |
| `last_run` | object or null | Only in responses: the latest real run, see [run log](#get-apiv1automationsaidruns). `null` when it never ran. Skips do not count. |

The types and their fields are listed by [`GET /automations/catalog`](#get-apiv1automationscatalog). Each field has a `kind` that sets what value it takes:

| `kind` | Value |
| --- | --- |
| `speaker` | A speaker id, non-empty string. |
| `speakers` | A list of speaker ids. |
| `scene` | A scene id. |
| `playlist` | A playlist id or URI. |
| `automation` | An automation id. |
| `time` | `"HH:MM"`, 24-hour, in the server's [time zone](#get-apiv1settings). |
| `weekdays` | A list of integers 0-6, Monday is 0. Empty or left out means every day for the `time` trigger. |
| `number` | A number inside the field's `min` and `max`, if it has them. |
| `enum` | One of the field's `options`. |
| `text` | A string. |
| `bool` | `true` or `false`. |
| `source` | An object with at least a `uri` string; also `id`, `title`, `subtitle`, `art_url`, `kind`, `service`, `metadata`, `queueable`. |

The built-in types:

| Kind | `type` | What it does |
| --- | --- | --- |
| trigger | `time` | At `at`, on `weekdays`. |
| trigger | `sun` | At `event` (`sunrise` or `sunset`) plus `offset_min` (-720 to 720). Needs a [location](#put-apiv1settingslocation). |
| trigger | `playback` | A `speaker` `started` or `stopped` playing; with `for_min` (1-1440) only once it has been in that state that long. |
| trigger | `volume_above` | A speaker's volume goes above `level` (0-100). |
| trigger | `source` | A speaker switches to a source `kind`: `tv`, `line_in`, `radio` or `service`. |
| trigger | `track` | A song starts whose `field` (`title`, `artist` or `album`) contains `match` (not blank). `speaker` is optional. |
| trigger | `playlist` | A playlist (`playlist_id`) starts, in `speaker` if given. `playlist_title` is for display. |
| trigger | `manual` | Never fires by itself. |
| condition | `time_window` | The time is from `from` up to, not including, `to`. If `to` is before `from` the window crosses midnight. |
| condition | `weekdays` | Today is in `days`. |
| condition | `speaker_playing` | `speaker` is playing (`playing` true) or not (false). |
| action | `play_scene` | Play `scene_id`. |
| action | `play_source` | Group `speakers` and play `source`. |
| action | `pause` | Pause `speakers`, or everything if left out. |
| action | `set_volume` | Set `speakers` to `volume`, or change by `delta` (-100 to 100). Give exactly one of the two. `fade_s` (0-600) fades. |
| action | `mute` | Mute or unmute `speakers` (`muted`). |
| action | `group` | Make `members` join `coordinator`. |
| action | `ungroup` | Take `speakers` out of their groups. If left out, every group member leaves; each group's main speaker stays. |
| action | `restore_grouping` | Put the speakers back into the groups the most recent `ungroup` action broke up. The server remembers that one grouping, not one per run. |
| action | `wait` | Wait `seconds` (0-3600). |
| action | `run_automation` | Run `automation_id`. It cannot run itself (directly or through another), and may nest at most 3 levels deep. |
| action | `sleep_timer` | Set `speakers` to `minutes` (0-1439; 0 clears). |

Speakers that are missing or unavailable when an action runs are skipped. The run still counts as `ok`, and the skipped speakers are named in its `error`: `skipped unavailable speakers: RINCON_X`.

How a trigger starts an automation (a run started by hand ignores all of this). A disabled automation is never looked at. Then, in this order: if it is already running, or finished less than 2 seconds ago, the trigger is dropped and nothing is recorded; if [away mode](#put-apiv1settingsaway) is on, it is skipped; if the cooldown has not passed, it is skipped; if a condition is not met, it is skipped. A **skip** is recorded in the [run log](#get-apiv1automationsaidruns) with its reason. Otherwise the actions run.

### GET /api/v1/automations/catalog

The trigger, condition and action types, so an editor can draw its forms.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/automations/catalog
```

```json
{
  "triggers": [
    {"type": "time", "label": "At a time", "needs_location": false,
     "fields": [{"name": "at", "kind": "time", "required": true, "label": "Time"},
                {"name": "weekdays", "kind": "weekdays", "required": false, "label": "Days"}]},
    {"type": "sun", "label": "Sunrise or sunset", "needs_location": true,
     "fields": [{"name": "event", "kind": "enum", "required": true, "label": "Event",
                 "options": ["sunrise", "sunset"]},
                {"name": "offset_min", "kind": "number", "required": false,
                 "label": "Offset (minutes)", "min": -720, "max": 720}]}
  ],
  "conditions": [],
  "actions": []
}
```

(Shortened: the real answer lists every type.) A field has `name`, `kind` (see above), `required`, `label` and, when they apply, `options`, `min` and `max`. `needs_location` is `true` for types that only work once a location is set.

Errors: none besides `401`.

### GET /api/v1/automations

All automations, ordered by name, each with `last_run`.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/automations
```

```json
[{"id": "morning", "name": "Morning", "enabled": true, "cooldown_s": 60,
  "triggers": [{"type": "time", "at": "07:00", "weekdays": [0, 1, 2, 3, 4]}],
  "conditions": [{"type": "time_window", "from": "06:00", "to": "09:00"}],
  "actions": [{"type": "set_volume", "speakers": ["RINCON_DEMO_A"], "volume": 20}],
  "last_run": {"at": 1795677374.295, "trigger": "manual", "ok": true, "error": null,
               "skipped": null}}]
```

Errors: none besides `401`.

### POST /api/v1/automations

Create an automation. The body is an automation without `id` and `last_run`; its items are not checked against speakers, scenes or playlists, only for shape.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | Not blank. |
| `triggers` | object[] | no | |
| `conditions` | object[] | no | |
| `actions` | object[] | yes | At least one. |
| `enabled` | boolean | no | Default `true`. |
| `cooldown_s` | integer | no | Default `60`. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Morning",
       "triggers": [{"type": "time", "at": "07:00", "weekdays": [0, 1, 2, 3, 4]}],
       "actions": [{"type": "set_volume", "speakers": ["RINCON_DEMO_A"], "volume": 20}]}' \
  $BASE/automations
```

Response: `201` with the automation, `last_run` `null`. An `automations_changed` WebSocket message follows.

Errors: `400 invalid_request` with a `detail` that names the problem (`automation name is empty`, `automation needs at least one action`, `unknown action type nope`, `set_volume needs exactly one of volume or delta`, `time: missing field at`, `field at: invalid value`, `cooldown_s must be a whole number ≥ 0`, `enabled must be true or false`, `triggers must be a list`, `actions entry needs a type`), `422` (the body is not a JSON object).

### GET /api/v1/automations/{aid}

One automation, with `last_run`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `aid` | string (path) | yes | Automation id. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/automations/morning
```

Response: `200`, as one element of the list. Errors: `404 not_found` (`unknown automation x`).

### PUT /api/v1/automations/{aid}

Replace an automation. The body is as for create. The one difference: if `enabled` is left out, the stored value stays, where for create it would be `true`. Everything else that is left out goes back to its default.

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Morning", "cooldown_s": 300,
       "actions": [{"type": "set_volume", "speakers": ["RINCON_DEMO_A"], "volume": 20}]}' \
  $BASE/automations/morning
```

Response: `200` with the automation. The id stays when the name changes. An `automations_changed` WebSocket message follows.

Errors: `400 invalid_request` (as for create), `404 not_found`, `422`.

### PUT /api/v1/automations/{aid}/enabled

Turn an automation on or off, leaving the rest as it is.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `aid` | string (path) | yes | Automation id. |
| `enabled` | boolean (body) | yes | |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled": false}' $BASE/automations/morning/enabled
```

Response: `200` with the automation. An `automations_changed` WebSocket message follows.

Errors: `404 not_found`, `422` (`enabled` missing or not a boolean).

### POST /api/v1/automations/{aid}/duplicate

Copy an automation. The copy is named `<name> copy` and is disabled.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/automations/morning/duplicate
```

Response: `201` with the copy (`id` `morning-copy`, `enabled` `false`, `last_run` `null`). An `automations_changed` WebSocket message follows.

Errors: `404 not_found`.

### DELETE /api/v1/automations/{aid}

Delete an automation and its run log.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/automations/morning
```

Response: `204`, no body. An `automations_changed` WebSocket message follows. Errors: `404 not_found`.

### POST /api/v1/automations/{aid}/run

Run an automation now, in the background. It ignores `enabled`, away mode, cooldown and conditions. The run is logged with the trigger `manual` and an `automation_ran` WebSocket message follows when it ends.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/automations/morning/run
```

Response: `202`.

```json
{"accepted": true}
```

Errors: `404 not_found`, `503 unavailable` (the server runs without the automation engine, which needs a speaker backend).

### GET /api/v1/automations/{aid}/runs

The run log, newest first. It keeps the latest 50 real runs and, separately, the latest 50 skips. The route returns the newest 50 of these, runs and skips together.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `aid` | string (path) | yes | Automation id. |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/automations/morning/runs
```

```json
[
  {"at": 1795677800.1, "trigger": "time", "ok": false, "error": null,
   "skipped": "condition not met: Between times"},
  {"at": 1795677374.3, "trigger": "manual", "ok": true, "error": null, "skipped": null}
]
```

| Field | Type | Meaning |
| --- | --- | --- |
| `at` | number | Unix time in seconds. |
| `trigger` | string | The trigger type that started it, `manual` for [`/run`](#post-apiv1automationsaidrun). |
| `ok` | boolean | `true` if every action finished. Always `false` on a skip. |
| `error` | string or null | Why a run failed; or, for a run that went fine, the speakers it skipped. `null` on a skip. |
| `skipped` | string or null | `null` for a real run. For a skip, why it did not run: `away mode`, `cooldown, 42 s left` or `condition not met: <label>`. |

Errors: `404 not_found`.

### POST /api/v1/automations/test

Test an automation that is not saved yet (or the draft of a saved one). The body is as for create. The real actions run now, nothing is logged and no `automation_ran` message is sent. The conditions are only checked: the answer says what a trigger would have seen.

If the body has an `id` that matches a saved automation, its run counts as that automation (so `run_automation` loop checks work); otherwise it runs as a draft.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Morning",
       "conditions": [{"type": "time_window", "from": "06:00", "to": "09:00"}],
       "actions": [{"type": "set_volume", "speakers": ["RINCON_DEMO_A"], "volume": 20}]}' \
  $BASE/automations/test
```

```json
{"done": true, "ok": true, "error": null,
 "conditions": [{"type": "time_window", "label": "Between times", "met": true}],
 "would_run": true}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `done` | boolean | `false` if the actions were still running after 8 seconds. They carry on in the background and `ok` and `error` are `null`. |
| `ok` | boolean or null | Whether the actions succeeded. |
| `error` | string or null | The failure, or the skipped speakers as in the run log. |
| `conditions` | object[] | Each condition with its `type`, `label` and whether it is `met` now. |
| `would_run` | boolean | `true` if every condition is met now. Cooldown, away mode and `enabled` are not part of it. |

Errors: `400 invalid_request` (as for create), `422`, `503 unavailable`.

### POST /api/v1/automations/{aid}/test

Test a saved automation the same way, with no body. Same response as [`POST /automations/test`](#post-apiv1automationstest).

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/automations/morning/test
```

Errors: `404 not_found`, `503 unavailable`.

## History

RoomEncore records what is played, for Home shelves and [suggestions](#suggestions). It is on by default and can be turned off with [`PUT /settings/history`](#put-apiv1settingshistory). History is kept for 180 days, up to 20,000 plays.

### GET /api/v1/history/recent

Recent plays, newest first.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `limit` | integer (query) | no | Default `20`, 1 to 50. |
| `speaker_id` | string (query) | no | Only plays that included this speaker. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/history/recent?limit=5"
```

```json
{
  "items": [
    {"ref": "spotify:album:abc", "kind": "album", "title": "Kind of Blue",
     "subtitle": "Miles Davis", "art_url": null, "duration_s": null, "playable": true,
     "browsable": false, "editable": false, "provider": "spotify",
     "played_at": "2026-11-26T08:15:30Z", "speakers": ["RINCON_DEMO_A"]}
  ]
}
```

Each item is an [item as in search](#get-apiv1search) plus:

| Field | Type | Meaning |
| --- | --- | --- |
| `played_at` | string | When it started, UTC, ISO 8601 with a `Z`. |
| `speakers` | string[] | Speaker ids the play was in. |

Items are made from the stored play, not looked up at the provider, so plays from a provider that has since been removed still show, and `browsable` and `editable` are `false`.

Errors: `422` (`limit` out of range).

### DELETE /api/v1/history

Delete all play history. This cannot be undone.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/history
```

Response: `204`, no body. Errors: none besides `401`.

## Settings

Server-wide settings. All the `PUT` and `DELETE` routes (except the location when it is refused) send a `settings_changed` WebSocket message.

The settings object:

| Field | Type | Meaning |
| --- | --- | --- |
| `location` | object or null | `lat` (number), `lon` (number), `tz` (an IANA time zone) and `source` (`manual`, `device` or `ha`). `null` until set. Used for sun triggers and the server's local time, including [suggestions](#get-apiv1suggestions) and time triggers. |
| `country` | string or null | A lowercase two-letter country code, or `null`. |
| `history_enabled` | boolean | Whether plays are recorded. Default `true`. |
| `tidy_queue` | boolean | Whether played songs leave the queue by themselves. Default `true`. |
| `away_mode` | boolean | When `true`, no automation starts from a trigger. Default `false`. |
| `public_url` | string or null | Base URL for party join links, set by `PUT /settings/public-url`. Default `null`. |

### GET /api/v1/settings

The settings.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/settings
```

```json
{"location": {"lat": 59.9, "lon": 10.7, "tz": "Europe/Oslo", "source": "manual"},
 "country": null, "history_enabled": true, "tidy_queue": true, "away_mode": false, "public_url": null}
```

Errors: none besides `401`.

### PUT /api/v1/settings/location

Set the location.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `lat` | number (body) | yes | -90 to 90. |
| `lon` | number (body) | yes | -180 to 180. |
| `tz` | string (body) | yes | An IANA time zone name, see [`/settings/timezones`](#get-apiv1settingstimezones). |
| `source` | string (body) | no | `manual` (default), `device` or `ha`. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"lat": 59.9, "lon": 10.7, "tz": "Europe/Oslo"}' $BASE/settings/location
```

```json
{"accepted": true}
```

Home Assistant never overrides what a person chose: a request with `source` `ha` is refused (`{"accepted": false}`, still `200`, nothing changed and no message sent) when the stored location's `source` is `manual` or `device`. The reply is only `accepted`; read the result with [`GET /settings`](#get-apiv1settings).

Errors: `400 invalid_request` (`unknown time zone: x`), `422` (`lat` or `lon` out of range, a missing field, an unknown `source`).

### PUT /api/v1/settings/country

Set or clear the country. It also picks the Apple Music catalogue storefront for [`GET /music/search`](#get-apiv1musicsearch) (which Home Assistant's search action calls) and, while Apple Music is signed out, for items, albums, artist pages, links and radio. A signed-in account's own storefront wins everywhere except `GET /music/search`. It applies at once, ahead of the server's `ROOMENCORE_COUNTRY` and Home Assistant's country.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `country` | string or null (body) | no | Two letters, any case; stored lowercase. `null` or left out clears it. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"country": "no"}' $BASE/settings/country
```

Response: `200` with the settings object.

Errors: `422` (not two letters).

### PUT /api/v1/settings/history

Turn play history on or off. Turning it off keeps what was recorded; use [`DELETE /history`](#delete-apiv1history) to erase it.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `enabled` | boolean (body) | yes | Strictly `true` or `false`; `"yes"` or `1` are refused. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled": false}' $BASE/settings/history
```

Response: `200` with the settings object. Errors: `422`.

### PUT /api/v1/settings/tidy-queue

Turn on or off the automatic removal of played songs from the queue. On by default. While it is on and a group plays its queue in order (shuffle off, repeat off), the songs before the current one are removed as the queue moves on, so the queue starts at the current song. With shuffle or repeat on, or while paused, nothing is removed. Turning it off keeps played songs in the queue; [`POST /groups/{group_id}/queue/clear-played`](#post-apiv1groupsgroup_idqueueclear-played) removes them by hand.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `enabled` | boolean (body) | yes | Strictly `true` or `false`. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled": false}' $BASE/settings/tidy-queue
```

Response: `200` with the settings object. Errors: `422`.

### PUT /api/v1/settings/away

Turn away mode on or off. While it is on, triggers do not start automations; each is recorded as a skip with the reason `away mode`. Running an automation by hand still works.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `enabled` | boolean (body) | yes | Strictly `true` or `false`. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"enabled": true}' $BASE/settings/away
```

Response: `200` with the settings object. Errors: `422`.

### GET /api/v1/settings/home

The Home layout: which sections Home shows, in what order and from which provider. A **section** is a `kind` plus a `provider`.

| Kind | What it shows | Offered by |
| --- | --- | --- |
| `recent` | Recently played | `roomencore` (play history) and providers that can list recent plays (Apple Music, Spotify) |
| `suggestions` | Suggestions | `roomencore` ("Usually played now") and providers with recommendations (Apple Music: your station and picks) |
| `playlists` | The first 20 playlists in the provider's library | providers with a playlist library (Sonos, Apple Music, Spotify) |
| `favourites` | The first 20 Sonos favourites | `sonos` |
| `pins` | A [pinned list](#get-apiv1settingshomepins). From `roomencore`: the `radio` list, titled "Radio". From a provider: that provider's list, titled with its name | `roomencore` and every provider except `sonos` |

`roomencore` is not a music provider: it stands for what RoomEncore keeps itself, the play history and the Radio list.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/settings/home
```

```json
{
  "sections": [
    {"kind": "suggestions", "provider": "roomencore"},
    {"kind": "recent", "provider": "roomencore"},
    {"kind": "recent", "provider": "spotify"}
  ],
  "custom": false,
  "options": [
    {"kind": "recent", "provider": "roomencore", "provider_name": "Play history", "status": "connected"},
    {"kind": "suggestions", "provider": "roomencore", "provider_name": "Play history", "status": "connected"},
    {"kind": "recent", "provider": "spotify", "provider_name": "Spotify", "status": "connected"},
    {"kind": "playlists", "provider": "spotify", "provider_name": "Spotify", "status": "connected"},
    {"kind": "favourites", "provider": "sonos", "provider_name": "Sonos", "status": "connected"},
    {"kind": "playlists", "provider": "sonos", "provider_name": "Sonos", "status": "connected"}
  ]
}
```

| Response field | Type | Meaning |
| --- | --- | --- |
| `sections` | list | The sections Home shows, top to bottom. A section not in the list is hidden. |
| `sections[].kind` | string | `recent`, `suggestions`, `playlists`, `favourites` or `pins`. |
| `sections[].provider` | string | A provider id from [`/music/providers`](#get-apiv1musicproviders), or `roomencore`. |
| `custom` | boolean | `false` while no layout is saved: `sections` is then the default, worked out from the providers there are now (play history suggestions and recent, the `pins` sections of the non-empty pinned lists (Radio first), then each provider's recent and suggestions). |
| `options` | list | Every section that can be shown, one per kind a provider offers, in registry order. |
| `options[].provider_name` | string | The provider's display name (for `roomencore`: `Play history`, or `Radio` for `pins`). |
| `options[].status` | string | The provider's [status](#get-apiv1musicproviders); a section from a provider that is not `connected` shows nothing until it is. |

A saved section whose provider is later removed or disconnected stays in `sections` and shows nothing. A `pins` section of a signed-out provider still shows.

Errors: none besides `401`.

### PUT /api/v1/settings/home

Save the Home layout. Sends `settings_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sections` | list (body) | yes | 0 to 50 sections, top to bottom. An empty list hides every section. |
| `sections[].kind` | string (body) | yes | `recent`, `suggestions`, `playlists`, `favourites` or `pins`. |
| `sections[].provider` | string (body) | yes | A provider that offers `kind` (see `options`), 1 to 64 characters. A section already in the saved layout is accepted even if its provider has since been removed, so the rest can still be reordered. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"sections": [{"kind": "recent", "provider": "apple"}, {"kind": "playlists", "provider": "sonos"}]}' \
  $BASE/settings/home
```

Response: `200` with the same shape as [`GET /settings/home`](#get-apiv1settingshome), `custom` now `true`.

Errors:

| Status | Code | When |
| --- | --- | --- |
| `400` | `invalid_request` | A section is listed twice (`section recent/apple is listed twice`), or its provider is unknown or does not offer that kind (`sonos does not offer a recent section`). |
| `422` | (none) | An unknown `kind`, a missing field, or more than 50 sections. |

Nothing is saved when the request fails.

### DELETE /api/v1/settings/home

Forget the saved layout and go back to the default. Sends `settings_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/settings/home
```

Response: `200` with the same shape as [`GET /settings/home`](#get-apiv1settingshome), `custom` `false`. Errors: none besides `401`.

### GET /api/v1/settings/home/pins

The pinned lists, shared by the household. `radio` holds stations from any service and is the Home section "Radio". Every other list is keyed by a provider id and holds what was put there from that service (shows, stations, episodes). Each entry is a copy of the item, so Home shows it without asking the service.

No request fields.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/settings/home/pins
```

```json
{"lists": {"radio": [
  {"ref": "s333:station:s123", "kind": "station", "title": "Example FM", "subtitle": null,
   "art_url": "https://art.example.com/fm.png", "playable": true, "browsable": false,
   "provider": "s333"}
]}}
```

| Response field | Type | Meaning |
| --- | --- | --- |
| `lists` | object | List key to items, in order. `radio` is always there; other lists only while they hold something. |
| `lists.*[].ref` | string | The item's ref, as [play](#post-apiv1groupsgroup_idqueueitems) takes it. |
| `lists.*[].kind` | string | The item's kind, such as `station` or `shelf`. |
| `lists.*[].title`, `subtitle`, `art_url` | string (the last two or null) | As they were when pinned. |
| `lists.*[].playable`, `browsable` | boolean | Whether it can be played, and whether it can be opened. |
| `lists.*[].provider` | string | The provider id it came from. |

The lists of a removed service, and its stations in `radio`, are kept and returned here but left out of Home. A signed-out service's entries still show on Home.

Errors: `401`.

### PUT /api/v1/settings/home/pins/{list_id}

Replace one list: this is how items are added, removed and reordered. Sends `settings_changed`. When a list goes from empty to non-empty and a saved [Home layout](#put-apiv1settingshome) lacks its `pins` section, the section is added at the end.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `list_id` | string (path) | yes | `radio`, or the id of a provider other than `sonos`. |
| `items` | list (body) | yes | 0 to 50 items, in order. An empty list clears it. |
| `items[].ref` | string (body) | yes | 1 to 500 characters, not repeated. |
| `items[].kind` | string (body) | yes | `track`, `album`, `artist`, `playlist`, `station` or `shelf`. `radio` takes only `station`. |
| `items[].title` | string (body) | yes | Up to 500 characters. |
| `items[].subtitle` | string or null (body) | no | Up to 500 characters. |
| `items[].art_url` | string or null (body) | no | Up to 2000 characters. |
| `items[].playable` | boolean (body) | no | Default `true`. |
| `items[].browsable` | boolean (body) | no | Default `false`. |
| `items[].provider` | string (body) | yes | The provider the ref names (the part before the first `:`). |

An item as another endpoint lists it can be sent as it is; other fields are ignored.

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"items": [{"ref": "s333:station:s123", "kind": "station", "title": "Example FM", "provider": "s333"}]}' \
  $BASE/settings/home/pins/radio
```

Response: `200` with the same shape as [`GET /settings/home/pins`](#get-apiv1settingshomepins).

Errors:

| Status | Code | When |
| --- | --- | --- |
| `400` | `invalid_request` | A malformed ref, a ref listed twice, a `provider` that is not the ref's, something other than a station in `radio`, or another provider's item in a provider list. |
| `404` | `not_found` | `list_id` is neither `radio` nor a provider with a list. |
| `422` | (none) | More than 50 items, a missing field or a value that is too long. |

Nothing is saved when the request fails.

### POST /api/v1/settings/home/pins/{list_id}/items

Add one item to the end of a list, as the list is now on the server, so two devices adding at the same time both keep their item. An item already in the list changes nothing. Sends `settings_changed`. Like [PUT](#put-apiv1settingshomepinslist_id), the first item of an empty list adds its `pins` section to a saved Home layout that lacks it.

The path and the body fields are those of `items[]` in the PUT above (the body is one item, not a list).

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"ref": "s333:station:s123", "kind": "station", "title": "Example FM", "provider": "s333"}' \
  $BASE/settings/home/pins/radio/items
```

Response: `200` with the same shape as [`GET /settings/home/pins`](#get-apiv1settingshomepins).

Errors: as for PUT, plus `400 invalid_request` when the list already has 50 items. Nothing is saved when the request fails.

### DELETE /api/v1/settings/home/pins/{list_id}/items

Remove one item from a list by its `ref` (query parameter, required). An item that is not in the list changes nothing. Sends `settings_changed`.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" \
  "$BASE/settings/home/pins/radio/items?ref=s333:station:s123"
```

Response: `200` with the same shape as [`GET /settings/home/pins`](#get-apiv1settingshomepins). Errors: `401`, `404 not_found` (no such list), `422` (no `ref`).

### GET /api/v1/settings/timezones

All the IANA time zone names the server accepts, sorted.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/settings/timezones
```

```json
["Africa/Abidjan", "Africa/Accra", "...", "Europe/Oslo", "...", "Zulu"]
```

Errors: none besides `401`.

### GET /api/v1/settings/https

Whether HTTPS works, and what address to use. The server looks the address's name up in DNS while answering, waiting at most 3 seconds.

No request fields.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/settings/https
```

```json
{"state": "on", "problem": null, "names": ["roomencore.example.com"],
 "expires": "2027-03-16T06:00:00Z", "address": "https://roomencore.example.com:8584",
 "public_url_covered": null, "port_mismatch": false,
 "dns": {"name": "roomencore.example.com", "addresses": ["192.168.1.5"], "points_here": true}}
```

| Response field | Type | Meaning |
| --- | --- | --- |
| `state` | string | `off`: no certificate or key file is configured. `external`: none is configured, but the [`public_url`](#put-apiv1settingspublic-url) setting is `https`, so something else (such as a reverse proxy) handles HTTPS. `error`: configured, but the server serves HTTP only. `on`: HTTPS is served. |
| `problem` | string or null | `cert_missing`, `key_missing`, `cert_unreadable` (the certificate or the key cannot be read or loaded: not valid PEM, a damaged chain, or a key too weak), `key_mismatch` (the key belongs to another certificate) or `key_encrypted`. In `error`, what was found at startup: it does not change when the files are fixed, restart the server. In `on`, set when renewed files could not be loaded and the old certificate is still served. |
| `names` | string array | DNS names in the certificate, wildcards included. Empty when there is none to read. In `error`, as read at startup. |
| `expires` | string or null | When the certificate expires, ISO 8601 UTC. In `error`, as read at startup. An expired certificate is still served. |
| `address` | string or null | The HTTPS address to use: the public address if it is `https` and the certificate covers it (always, in `external`), else `https://` plus the certificate's first non-wildcard name, with the port of the request's `Host` header. `null` when there is neither. In `error` it does not answer over HTTPS yet. |
| `public_url_covered` | boolean or null | Whether the certificate covers the host of the `https` public address (the port is ignored; a wildcard covers one label). `null` without an `https` public address or certificate names, and in `external`. |
| `port_mismatch` | boolean | `true` only in `on`, when `address` is the saved public address, `dns.points_here` is `true` and the address's port (443 when it names none) differs from the server's configured port. Ignore it when a port mapping (such as Docker publishing port 443 to the server's port) or a reverse proxy on the same machine forwards that port. |
| `dns` | object or null | The lookup of `address`'s name. `null` without an address, and in `off` and `external`. |
| `dns.name` | string | The host name looked up. |
| `dns.addresses` | string array | The IP addresses the server got. Empty when the name does not resolve or the lookup took too long. |
| `dns.points_here` | boolean or null | Whether one of them is the server's network address. `null` when the server cannot tell its own address. |

Errors: `401`.

## Party

Party mode lets guests request songs from their phones. One party runs at a time, in one speaker, on one music service. The host routes below use the API token. A guest joins with the party code ([`POST /party/join`](#post-apiv1partyjoin)) and gets a guest token that only opens the [guest routes](#get-apiv1guestparty); it is never accepted on host routes, and the API token is not accepted on guest routes (both give `401`). Songs go into the normal Sonos queue; RoomEncore never streams audio. For the host's point of view see the [party guide](guides/party.md).

How limits work. A guest's **waiting** songs are their pending requests plus their queued songs that are still ahead of the current track in the queue; when a song starts playing it stops counting. A song the guest requested more than once counts only as many times as it is still ahead in the queue. A guest's requests are handled one at a time, so sending several at once cannot get past a limit. `max_waiting` caps that number (default 3). `max_total` caps pending plus queued requests over the whole party (default none). Rejected and removed requests do not count.

### GET /api/v1/party

The running party, or `{"active": false}`.

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/party
```

```json
{"active": true, "group_id": "RINCON_A", "service": "spotify", "code": "k3Jx9",
 "approval": true, "max_waiting": 3, "max_total": null, "started_at": 1790000000.0,
 "join_path": "/party#c=k3Jx9", "join_url": "http://192.168.1.5:8584/party#c=k3Jx9",
 "guests": [{"id": 1, "name": "Ann", "blocked": false, "joined_at": 1790000100.0}],
 "requests": [{"id": 7, "guest_id": 1, "ref": "spotify:track:abc", "title": "Africa",
               "artist": "Toto", "art": null, "uri": "x-sonos-spotify:abc",
               "status": "pending", "created_at": 1790000200.0}]}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `active` | boolean | `false` is the only field when no party runs. |
| `group_id`, `service` | string | The speaker and the provider id guests search. |
| `code` | string | The join code, the credential in the link. |
| `approval` | boolean | Requests wait for approval. |
| `max_waiting`, `max_total` | integer, integer or null | The per-guest limits. |
| `started_at` | number | Unix time. |
| `join_path` | string | `/party#c=<code>`; the code is in the fragment so it is never sent to a server. |
| `join_url` | string | The full link for a QR code: the [`public_url`](#put-apiv1settingspublic-url) setting if set, else the address of this request, with a `localhost`, `127.0.0.1` or `::1` host replaced by the server's network address. |
| `guests` | array | Joined guests: `id`, `name`, `blocked`, `joined_at`. |
| `requests` | array | The latest 100 requests, newest first, as in [`POST /guest/requests`](#post-apiv1guestrequests). |

### PUT /api/v1/party

Start a party, or change the running one (guests stay). Sends `party_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `group_id` | string (body) | yes | The speaker (group) the party plays in. `404 not_found` when unknown. |
| `service` | string (body) | yes | The provider guests search, for example `spotify`. `400 invalid_request` when it is not connected, cannot search, or is an [added service](#get-apiv1musiccatalog) (`service_id`). |
| `approval` | boolean (body) | no | Hold requests until approved. Default `true` on start. Omitted or `null` on an update: unchanged. |
| `max_waiting` | integer (body) | no | Songs a guest may have waiting, 1 to 20. Default 3. Omitted or `null` on an update: unchanged. |
| `max_total` | integer or null (body) | no | Songs a guest may request in all, 1 to 200, or `null` for no cap. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"group_id": "RINCON_A", "service": "spotify"}' $BASE/party
```

Response: `200` with the party, as in `GET /party`.

### DELETE /api/v1/party

End the party and forget its guests and requests. Sends `party_changed`. Response `204`, also when none is running.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/party
```

### POST /api/v1/party/code

Replace the join code; joined guests stay. Sends `party_changed`. Response `200` with the party; `404 not_found` when none is running.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/code
```

### POST /api/v1/party/requests/{request_id}/approve

Queue a pending request at the end of the speaker's queue. Sends `party_changed`. Response `200` with the request (`status` `queued`). Errors: `404 not_found`, `409 conflict` when it is not pending.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/approve
```

### POST /api/v1/party/requests/{request_id}/reject

Reject a pending request. Sends `party_changed`. Response `204`. Errors: `404 not_found`, `409 conflict` when it is not pending.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/reject
```

### DELETE /api/v1/party/requests/{request_id}

Remove a request: a queued song still waiting in the queue (first match after the current track) is deleted from it, and the request becomes `removed`. Sends `party_changed`. Response `204`. Errors: `404 not_found`.

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7
```

### PUT /api/v1/party/guests/{guest_id}

Block or unblock a guest. Blocking rejects their pending requests and makes their token return `403 blocked`. Sends `party_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `blocked` | boolean (body) | yes | `true` to block, `false` to unblock. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked": true}' $BASE/party/guests/3
```

Response: `200` with the guest `{"id", "name", "blocked", "joined_at"}`. Errors: `404 not_found`.

### POST /api/v1/party/join

Join the running party with its code. No API token needed. At most 10 attempts a minute per
client address.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `code` | string (body) | yes | The party code from the join link. |
| `name` | string (body) | yes | The guest's name, trimmed, 1 to 30 characters, no control characters (line breaks, text-direction marks). |

```bash
curl -X POST -H "Content-Type: application/json" -d '{"code": "abc", "name": "Ann"}' $BASE/party/join
```

Response: `200` `{"token": "...", "guest": {"id": 1, "name": "Ann"}}`. The token is the guest's bearer token.

Errors: `400 invalid_request` (bad name), `404 not_found` (no party or wrong code), `429 rate_limited`.

### GET /api/v1/guest/party

The party as a guest sees it. Needs a guest token (from [`POST /party/join`](#post-apiv1partyjoin)), not the API token. Guests poll this every 5 seconds.

```bash
curl -H "Authorization: Bearer $GUEST_TOKEN" $BASE/guest/party
```

```json
{"speaker": "Living Room", "service": "spotify", "approval": true,
 "limits": {"max_waiting": 3, "max_total": null},
 "now_playing": {"title": "Africa", "artist": "Toto", "art": null},
 "mine": [{"id": 7, "guest_id": 1, "ref": "spotify:track:abc", "title": "Song", "artist": "Band",
           "art": null, "uri": "x-sonos-spotify:abc", "status": "pending", "created_at": 1790000000.0}],
 "waiting": 1, "total": 1}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `speaker` | string | Name of the speaker the party plays in. |
| `service` | string | The provider id guests search. |
| `approval` | boolean | Requests wait for the host to approve. |
| `limits` | object | `max_waiting` and `max_total` (`null` = no cap). |
| `now_playing` | object or null | `title`, `artist`, `art` of the current track. A radio stream has the station as `title` and the song as `artist` (`"Band – Song"`, or `null`); a podcast episode has the show as `artist`. `null` when nothing plays. |
| `mine` | array | The guest's own requests, as in [`POST /guest/requests`](#post-apiv1guestrequests). |
| `waiting` | integer | Pending requests plus queued ones still ahead in the queue. |
| `total` | integer | Pending plus queued requests; this counts against `max_total`. |

Errors: `401 unauthorized` (unknown token, or the party ended), `403 blocked`, `404 not_found` (no party).

### GET /api/v1/guest/search

Search tracks on the party's service only. Needs a guest token.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `q` | string (query) | yes | Search text, 1 to 200 characters. |
| `limit` | integer (query) | no | 1 to 25. Default 10. |
| `cursor` | string (query) | no | The `next` of the previous page, for the following one. |

```bash
curl -G -H "Authorization: Bearer $GUEST_TOKEN" --data-urlencode "q=africa" $BASE/guest/search
curl -G -H "Authorization: Bearer $GUEST_TOKEN" --data-urlencode "q=africa" \
  --data-urlencode "cursor=10" $BASE/guest/search
```

Response: `200` `{"items": [{"ref", "title", "artist", "album", "art"}], "next": "10"}`. `album` is `null` for now. `next` is a cursor for the next page, or `null` when there is no more. A service that times out or fails gives an empty list.

Errors: `400 invalid_request` (a `cursor` that isn't one), `401`, `403 blocked`, `404 not_found` (no party), `422` (`q` missing, `limit` over 25).

### POST /api/v1/guest/requests

Ask for a song. With approval on, the request is `pending` until the host approves it; with approval off the song goes to the end of the speaker's queue at once (`queued`). Sends `party_changed` to hosts. Needs a guest token.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `ref` | string (body) | yes | A track ref from [`GET /guest/search`](#get-apiv1guestsearch). Must belong to the party's service. |

```bash
curl -X POST -H "Authorization: Bearer $GUEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"ref": "spotify:track:abc"}' $BASE/guest/requests
```

Response: `201` with the request:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | integer | Request id, used by the host routes. |
| `guest_id` | integer | The requesting guest. |
| `ref`, `title`, `artist`, `art` | string, string, string or null, string or null | The song. |
| `uri` | string | The Sonos URI queued. |
| `status` | string | `pending`, `queued`, `rejected` or `removed`. |
| `created_at` | number | Unix time. |

Errors: `400 invalid_request` (not a track, or not of the party's service), `401`, `403 blocked`, `404 not_found` (no party), `422 limit_waiting` and `422 limit_total` (`detail` names the limit, for example "You can have 3 songs waiting at once").

### PUT /api/v1/settings/public-url

Set the base URL party join links are built on, or `null` to use the request's own address. Sends `settings_changed`.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `url` | string or null (body) | yes | An `http` or `https` origin with no path, query or fragment. A trailing `/` is dropped. |

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url": "https://music.example.com"}' $BASE/settings/public-url
```

Response: `200` with the same shape as [`GET /settings`](#get-apiv1settings).

Errors: `400 invalid_request` when the URL is not an http(s) origin.

## Pairing

Pairing adds a phone without copying the API token by hand. A device that already has the token asks for a short code ([`POST /pairing`](#post-apiv1pairing)); the new phone trades the code for the token ([`POST /pairing/claim`](#post-apiv1pairingclaim)), which needs no token. The token a phone gets is the same API token, with full access. Codes live in memory only, so a restart cancels them. For the web app's side see [Adding a phone](guides/web-app.md#adding-a-phone).

### POST /api/v1/pairing

Make a pairing code. No body.

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/pairing
```

```json
{"code": "042917", "expires_at": 1790000300.0,
 "pair_url": "http://192.168.1.5:8584/#pair=042917"}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `code` | string | Six digits, leading zeros kept. Valid for 5 minutes and one claim. |
| `expires_at` | number | Unix time when the code stops working. |
| `pair_url` | string | A link for a QR code: the [`public_url`](#put-apiv1settingspublic-url) setting if set, else the address of this request (a loopback host is replaced by the server's network address), then `/#pair=<code>`. Opening it in the web app claims the code. |

At most 5 codes are live at once; making a sixth cancels the oldest.

### POST /api/v1/pairing/claim

Trade a pairing code for the API token. Public: no `Authorization` header. The code is used up on success.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `code` | string (body) | yes | The six digits from `POST /pairing`, at most 20 characters. |

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"code": "042917"}' $BASE/pairing/claim
```

```json
{"token": "3qX...the API token..."}
```

Errors:

- `404 not_found`: the code is wrong, expired or already used.
- `429 rate_limited`: 5 wrong codes from this client in the last minute. Try again a minute later.
- After 20 wrong codes in total (from any client), every live code is cancelled and the count starts over; make a new code.

## Art

### GET /api/v1/art

Speaker artwork through the server. Speakers serve covers over plain `http` on port 1400, which an `https` page may not load. An `<img>` tag cannot send a bearer header, so this is the one route that takes the token as a **query parameter** (`token`) instead. This is the same as the WebSocket. Because of that, the token ends up in URLs: put it only in image addresses, never in links people share.

Only URLs of a known speaker are fetched: `http`, port 1400 and an IP that belongs to a speaker in [`/state`](#get-apiv1state). The server asks the speaker, and keeps the last 128 images in memory.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `u` | string (query) | yes | The artwork URL as the speaker gave it, URL-encoded. |
| `token` | string (query) | yes | The API token. |

```bash
curl -G "$BASE/art" \
  --data-urlencode "u=http://192.168.1.20:1400/getaa?s=1&u=x-sonosapi-radio%3ajazz" \
  --data-urlencode "token=$TOKEN" -o cover.jpg
```

Response: `200` with the image bytes and the speaker's `Content-Type` (`image/jpeg` if it gave none), with `Cache-Control: private, max-age=86400`.

Errors, here with the plain body `{"detail": "..."}` and no `error` code:

| Status | Body | When |
| --- | --- | --- |
| 400 | `{"detail": "not a speaker artwork URL"}` | `u` is not `http` on port 1400 at a speaker's IP. |
| 401 | `{"error": "unauthorized"}` | `token` missing or wrong. |
| 422 | FastAPI's list | `u` missing. |
| 502 | `{"detail": "speaker did not return the artwork"}` | The speaker failed or has no such image. |

## Websocket

### Connecting

```
ws://<host>:<port>/api/v1/ws?token=<token>
```

Use `wss://` when the server has a certificate. A browser cannot set headers on a WebSocket, so the token goes in the `token` query parameter, not the `Authorization` header. The route is not part of [`openapi.json`](api/openapi.json).

The server accepts the connection first and then checks the token. A wrong or missing token gets a close with code `4401`, and nothing is sent first. That order is deliberate: a close before accept reaches a browser as the generic code `1006`, which cannot be told from a network failure.

After a good connect the server sends one [`state`](#state) message straight away, then pushes the messages below as things happen. Every message is a JSON object with a `type`. A client should ignore types it does not know. There is no replay: after a reconnect, the first `state` is the catch-up, and a client that cares about the other events should reload what they changed (the queue, scenes, automations).

What the connection does not do: it has no subscriptions, every client gets every message, and it takes no commands. Everything is changed through the REST routes.

Throttling: `state` messages are sent at most once every 50 ms. If more changes come in during that time, the client gets one `state` with the latest. Other messages are not throttled.

Client messages: the server reads JSON from the client for one thing, `{"type": "ping"}`, answered with [`pong`](#pong). Use it as a keep-alive. Any other message is ignored. A message that is not valid JSON closes the connection (code `1011`).

```bash
# websocat is one convenient client
websocat "ws://localhost:8584/api/v1/ws?token=$TOKEN"
```

```js
const ws = new WebSocket(`ws://${host}:8584/api/v1/ws?token=${token}`);
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === "state") render(msg.state);
};
ws.onclose = (e) => { if (e.code === 4401) console.error("bad token"); };
```

### state

The whole household, sent on connect and again whenever a speaker or group changes (throttled, see above).

```json
{"type": "state",
 "state": {"version": 12,
           "speakers": {"RINCON_DEMO_A": {"id": "RINCON_DEMO_A", "name": "Living Room",
                                       "volume": 20, "group_id": "RINCON_DEMO_A"}},
           "groups": {"RINCON_DEMO_A": {"id": "RINCON_DEMO_A", "playback": "playing",
                                        "queue_version": 3}}}}
```

(Shortened.) `state` is exactly the body of [`GET /state`](#get-apiv1state), with the full fields shown there. As in `GET /state`, a track that has a `uri` also carries a `ref` (when a music provider knows it) or a `raw_ref`.

### queue_changed

A group's queue changed. Reload it with [`GET /groups/{group_id}/queue`](#get-apiv1groupsgroup_idqueue). `queue_version` equals the same field of the group in `state`.

```json
{"type": "queue_changed", "group_id": "RINCON_DEMO_A", "queue_version": 4}
```

### error

A command that returns before it finishes (queueing in the background, playing a scene) failed. `group_id` is the group it was for, `error` a code from the table under [Errors](#errors) and `detail` the text.

```json
{"type": "error", "group_id": "RINCON_DEMO_A", "error": "speaker_error",
 "detail": "could not reach the speaker"}
```

Sent after [`POST /groups/{group_id}/queue`](#post-apiv1groupsgroup_idqueue) and [`POST /groups/{group_id}/queue/items`](#post-apiv1groupsgroup_idqueueitems) when the background work fails, and after a failed scene [play](#post-apiv1scenesscene_idplay).

### scenes_changed

A scene was created, changed or deleted, by any client. Reload [`GET /scenes`](#get-apiv1scenes). No other fields.

```json
{"type": "scenes_changed"}
```

### settings_changed

A setting changed. Reload [`GET /settings`](#get-apiv1settings); when the [Home layout](#get-apiv1settingshome) changed, reload it and [`/music/home`](#get-apiv1musichome) too. No other fields.

```json
{"type": "settings_changed"}
```

### party_changed

The party, its guests or its requests changed. Reload [`GET /party`](#get-apiv1party). No other fields.

```json
{"type": "party_changed"}
```

### automation_ran

A real automation run ended, started by a trigger or by [`/run`](#post-apiv1automationsaidrun). Not sent for a skip or for a test run.

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Automation id. |
| `name` | string | Its name. |
| `ok` | boolean | Whether every action finished. |
| `error` | string or null | The failure, or, when `ok`, the speakers that were skipped. |
| `trigger` | string | The trigger type, or `manual`. |

```json
{"type": "automation_ran", "id": "morning", "name": "Morning", "ok": true,
 "error": null, "trigger": "time"}
```

### automations_changed

An automation was created, changed, enabled or disabled, duplicated or deleted. Reload [`GET /automations`](#get-apiv1automations). No other fields.

```json
{"type": "automations_changed"}
```

### playlist_changed

A playlist was edited through RoomEncore (add, remove, reorder, rename or delete). Reload it. Edits made in the music service's own app do not send this.

```json
{"type": "playlist_changed", "ref": "spotify:playlist:xyz"}
```

### music_accounts_changed

A provider account was connected or disconnected. Reload [`GET /music/providers`](#get-apiv1musicproviders). No other fields.

```json
{"type": "music_accounts_changed"}
```

### notice

Something a person should be told. `code` says what.

| `code` | Meaning |
| --- | --- |
| `spotify_fallback` | Spotify's own sign-in was revoked, and RoomEncore fell back to the Spotify account linked in the Sonos app. Search still works, the library does not. Reconnect Spotify to get it back. |

```json
{"type": "notice", "code": "spotify_fallback"}
```

### source_changed

The automation engine saw a group start playing a different kind of source. It is sent only while the server runs the automation engine.

| Field | Type | Meaning |
| --- | --- | --- |
| `group_id` | string | The group. |
| `speaker_ids` | string[] | Its speakers. |
| `kind` | string | `tv`, `line_in`, `radio` or `service`. |
| `prev` | string or null | The kind before, `null` if nothing was playing. |

```json
{"type": "source_changed", "group_id": "RINCON_DEMO_A", "speaker_ids": ["RINCON_DEMO_A"],
 "kind": "radio", "prev": "service"}
```

### track_changed

The automation engine saw a group start a different track.

| Field | Type | Meaning |
| --- | --- | --- |
| `group_id` | string | The group. |
| `speaker_ids` | string[] | Its speakers. |
| `title` | string | |
| `artist` | string or null | |
| `album` | string or null | |

```json
{"type": "track_changed", "group_id": "RINCON_DEMO_A", "speaker_ids": ["RINCON_DEMO_A"],
 "title": "Creep", "artist": "Radiohead", "album": "Pablo Honey"}
```

### pong

The answer to a client's `{"type": "ping"}`.

```json
{"type": "pong"}
```
