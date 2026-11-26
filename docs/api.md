# RoomEncore API reference

The REST API of the RoomEncore server. Every route sits under `/api/v1`. This file is checked against the running app by `server/tests/test_docs_api.py`: each route has exactly one `### METHOD /path` section. The machine-readable spec is [`docs/api/openapi.json`](api/openapi.json).

## Contents

- [Basics](#basics)
- [Health and state](#health-and-state)
- [Rooms](#rooms)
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
- [Art](#art)

## Basics

### Base URL

```
http://<host>:<port>/api/v1
```

The default port is `8584` (`ROOMENCORE_PORT`). When a certificate is configured the server speaks HTTPS on the same port. In the examples below, `$BASE` is `http://<host>:8584/api/v1` and `$TOKEN` is your API token.

### Authentication

Every route needs a bearer token, except `GET /health` (and the art route, see [Art](#art)).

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
- A room id is the Sonos player uid (`RINCON_...`). A group id is the id of its coordinator room, so a group's id equals its `coordinator_id`. Take ids from [`GET /state`](#get-apiv1state).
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
| 403 | `not_editable` | The playlist cannot be edited by RoomEncore. |
| 404 | `not_found` | Unknown room, group or route. For an unknown route `detail` is the request path. |
| 409 | `needs_link` | A music service needs to be linked before use. |
| 409 | `provider_not_connected` | The music provider is not connected. |
| 409 | `provider_auth_expired` | The provider's sign-in has expired; reconnect it. |
| 409 | `playlist_changed` | The playlist changed since it was read; reload and retry. |
| 422 | (none) | The request failed validation. Body is FastAPI's `{"detail": [...]}` list, see below. |
| 502 | `speaker_error` | A speaker failed or could not be reached. |
| 502 | `service_error` | The music service returned an error. |
| 503 | `busy` | A music service is rate-limiting; try again later. |
| 503 | `unavailable` | The server is not running something the feature needs, for example speakers. |
| 500 | `internal_error` | A RoomEncore error that has no code of its own. |

Two cases do not use this body. A wrong HTTP method on a known path gives `405` with FastAPI's default `{"detail": "Method Not Allowed"}`. An unexpected exception in a handler gives `500` with Starlette's plain-text body `Internal Server Error`, not JSON.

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

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl $BASE/health
```

```json
{"status": "ok", "version": "0.11.0"}
```

Errors: none. (`HEAD /api/v1/health` also works and returns the headers only.)

### GET /api/v1/state

The whole household: every room and group, as a snapshot. This is the same object the WebSocket sends in its `state` message.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| (none) | | | |

```bash
curl -H "Authorization: Bearer $TOKEN" $BASE/state
```

```json
{
  "version": 1,
  "rooms": {
    "RINCON_DEMO_A": {
      "id": "RINCON_DEMO_A", "name": "Living Room", "model": "Fake", "ip": "127.0.0.1",
      "available": true, "volume": 20, "muted": false, "group_id": "RINCON_DEMO_A",
      "bass": 0, "treble": 0, "loudness": true, "eq_supported": true
    }
  },
  "groups": {
    "RINCON_DEMO_A": {
      "id": "RINCON_DEMO_A", "coordinator_id": "RINCON_DEMO_A",
      "member_ids": ["RINCON_DEMO_A"], "name": "Living Room", "playback": "stopped",
      "volume": 20, "muted": false, "track": null, "position_s": null, "position_at": null,
      "queue_position": null, "queue_version": 0, "shuffle": false, "repeat": "off",
      "crossfade": false, "sleep_timer_s": null, "sleep_timer_at": null
    }
  }
}
```

Top level:

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | integer | Counts up on every change to the snapshot. |
| `rooms` | object | Rooms by id. |
| `groups` | object | Groups by id. |

Room:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Sonos player uid, `RINCON_...`. |
| `name` | string | The room name set in Sonos. |
| `model` | string | Speaker model. |
| `ip` | string | Speaker IP address. |
| `available` | boolean | `false` when the speaker is offline. |
| `volume` | integer | 0-100. |
| `muted` | boolean | |
| `group_id` | string | The group this room belongs to. |
| `bass`, `treble` | integer | -10 to 10. |
| `loudness` | boolean | Loudness compensation. |
| `eq_supported` | boolean | `false` when the speaker has no EQ. |

Group:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | Same as `coordinator_id`. |
| `coordinator_id` | string | The room that leads the group. |
| `member_ids` | string[] | All rooms in the group, coordinator included. |
| `name` | string | The coordinator's name, plus ` + N` for N other members. |
| `playback` | string | `playing`, `paused`, `stopped` or `transitioning`. |
| `volume` | integer | Group volume, 0-100. |
| `muted` | boolean | |
| `track` | object or null | The current track, see below. |
| `position_s` | integer or null | Playback position in seconds, as of `position_at`. |
| `position_at` | number or null | Epoch seconds when `position_s` was read. Add the time since then while `playing`. |
| `queue_position` | integer or null | 0-based position of the current track in the queue. |
| `queue_version` | integer | Counts up whenever the queue changes. |
| `shuffle` | boolean | |
| `repeat` | string | `off`, `all` or `one`. |
| `crossfade` | boolean | |
| `sleep_timer_s` | integer or null | Seconds the sleep timer was set to, or `null`. |
| `sleep_timer_at` | number or null | Epoch seconds when the timer was set, or `null`. |

Track (also used in the queue):

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string | |
| `artist`, `album` | string or null | |
| `art_url` | string or null | |
| `duration_s` | integer or null | |
| `uri` | string or null | The Sonos URI. |
| `service` | string or null | The music service, when known. |
| `ref` | string | Added when a connected provider recognises the `uri`. |
| `raw_ref` | string | Added when no provider does: `sonos:raw:` plus the URL-safe base64 of the `uri`. Accepted wherever a playlist item is added. |

Errors: none beyond `401`.

## Rooms

### POST /api/v1/rooms/{room_id}/volume

Set one room's volume.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `room_id` | string (path) | yes | Room id. |
| `volume` | integer (body) | yes | 0-100. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"volume": 25}' $BASE/rooms/RINCON_DEMO_A/volume
```

Response: `204`, no body.

Errors: `404 not_found` (unknown room), `422` (volume outside 0-100), `502 speaker_error`.

### POST /api/v1/rooms/{room_id}/mute

Mute or unmute one room.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `room_id` | string (path) | yes | Room id. |
| `muted` | boolean (body) | yes | `true` to mute. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"muted": true}' $BASE/rooms/RINCON_DEMO_A/mute
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

### POST /api/v1/rooms/{room_id}/eq

Set a room's bass, treble or loudness. Send at least one; fields you leave out stay as they are.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `room_id` | string (path) | yes | Room id. |
| `bass` | integer (body) | no | -10 to 10. |
| `treble` | integer (body) | no | -10 to 10. |
| `loudness` | boolean (body) | no | Loudness compensation on or off. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"bass": 3, "loudness": false}' $BASE/rooms/RINCON_DEMO_A/eq
```

Response: `204`, no body.

Errors:

- `400 invalid_request`: none of `bass`, `treble`, `loudness` was sent (`"eq needs bass, treble or loudness"`), or the room does not support EQ (`eq_supported` is `false` in the state).
- `404 not_found`: unknown room.
- `422`: `bass` or `treble` outside -10 to 10.
- `502 speaker_error`.

### POST /api/v1/rooms/{room_id}/ungroup

Take a room out of its group. It becomes a group of its own.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `room_id` | string (path) | yes | Room id. |

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/rooms/RINCON_DEMO_B/ungroup
```

Response: `204`, no body.

Errors: `404 not_found`, `502 speaker_error`.

## Groups and playback

A group id is its coordinator's room id.

### PUT /api/v1/groups

Set the membership of a group. The listed rooms end up together, led by `coordinator_id`; rooms that were in the coordinator's old group but are not listed are dropped from it. If the old leader is left out, the music is handed to the new coordinator rather than the group breaking up.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `coordinator_id` | string (body) | yes | Room that will lead the group. |
| `member_ids` | string[] (body) | yes | The other rooms. The coordinator may be listed; it is ignored. An empty list leaves the coordinator alone. |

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

Errors: `404 not_found` (a room id is unknown), `422` (a missing field), `502 speaker_error`.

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

Set the volume of every room in the group to the same value.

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

The queue is the Sonos queue of the group's coordinator. RoomEncore reads and edits it on the speakers and keeps no copy. Positions are 0-based. Whenever the queue changes, the group's `queue_version` goes up and the WebSocket sends a `queue_changed` message.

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
| `replace` | Clear the queue, add this, and play it. |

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
| `context` | string or null (body) | no | A ref for the album or playlist `ref` belongs to, up to 500 characters. With `play_now` or `replace`, the whole container is queued and playback jumps to the item. With `next` or `end` it is ignored. |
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
| `kinds` | string (query) | no | Comma-separated kinds: `track`, `album`, `artist`, `playlist`, `station`, `shelf`. Default `track,album,artist,playlist,station`. |
| `providers` | string (query) | no | Comma-separated provider ids to search, for example `spotify,apple`. Default: all. |
| `limit` | integer (query) | no | Items per kind per provider. Default `10`, 1 to 50. |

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
| `groups[].sections` | object | Items by kind. |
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
| `playable` | boolean | Can be sent to the queue. |
| `browsable` | boolean | Has children, see `GET /music/items/{ref}/children`. |
| `editable` | boolean | A playlist RoomEncore can edit. |
| `provider` | string | Provider id. |
| `entry_id` | string | Only on playlist entries; identifies one entry for removal. |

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
| `room_id` | string (query) | no | Only count plays that included this room, and leave out what is playing in its group. |

```bash
curl -H "Authorization: Bearer $TOKEN" "$BASE/suggestions?limit=5&room_id=RINCON_DEMO_A"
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

_Documented in a later section._

## Library

_Documented in a later section._

## Media

_Documented in a later section._

## Scenes

_Documented in a later section._

## Automations

_Documented in a later section._

## History

_Documented in a later section._

## Settings

_Documented in a later section._

## Art

_Documented in a later section._
