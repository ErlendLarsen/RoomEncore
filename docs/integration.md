# RoomEncore Home Assistant integration

Reference for building automations and dashboard cards on top of the `roomencore` integration (`custom_components/roomencore/`, HA 2026.10+). Every example below is taken from the integration's tests (`integration-tests/tests/`).

The integration talks to one RoomEncore server per config entry: REST with the server token, plus one live WebSocket. It forwards; the server decides. The token never reaches the browser.

- Install and discovery: see the README. With the add-on, HA shows the discovered server and you confirm it. Otherwise enter the server URL and token.
- `entry_id` / `config_entry_id` is optional everywhere when exactly one server is configured, and required when more than one RoomEncore server is configured. The card (`custom:roomencore-panel`) then needs `entry_id: <config entry id>` in its config; without it the websocket commands fail with `not_found` ("several RoomEncore servers; pass entry_id") and the card stays offline.
- Advertised host: the add-on announces `127.0.0.1` by default (`ROOMENCORE_ADVERTISE_HOST` overrides). When the add-on has `certfile`/`keyfile` it serves only HTTPS, announces `"ssl": true`, and the integration connects with `https://` without verifying the certificate (it names the public host, not the announced address). URLs you enter yourself are always verified.
- Discovery payload (Supervisor, service `roomencore`): `{"host": "127.0.0.1", "port": 8584, "token": "<api token>", "ssl": false}`. A newer token or a changed `ssl` for a known host:port updates that entry and reloads it.

## Entities

### `media_player.roomencore_<room>`

One per room, named after the room (`media_player.roomencore_living_room`, `media_player.roomencore_kitchen`). These ids are separate from the core Sonos integration's, so both can run together. The device is the room (identifier `("roomencore", room_id)`, manufacturer "Sonos", model from the speaker). Updates are pushed (about 1 s). The entity is `unavailable` when the server is unreachable or the room is offline.

A room's transport controls its whole group, as in the Sonos app. Volume and mute are per room.

| State | Meaning |
|---|---|
| `playing`, `paused` | group playback |
| `idle` | stopped |
| `buffering` | transitioning |

Attributes (Kitchen is in the Living Room's group; example from `test_media_player.py`):

| Attribute | Example | Notes |
|---|---|---|
| `volume_level` | `0.25` | room volume 0-100 divided by 100 |
| `is_volume_muted` | `false` | |
| `media_title` / `media_artist` / `media_album_name` | `Song` / `Band` / `Record` | from the group's current track |
| `media_duration`, `media_position` | `200`, `12` | seconds |
| `entity_picture` | | track art; speaker art goes through HA's image proxy |
| `group_members` | `["media_player.roomencore_living_room", "media_player.roomencore_kitchen"]` | room entities in the group |
| `shuffle` | `false` | |
| `repeat` | `off` | `off`, `all` or `one` |

Supported features: play, pause, stop (same as pause), next, previous, seek, volume set, volume step, mute, shuffle, repeat, grouping (`media_player.join` / `unjoin`), play media, enqueue.

`media_player.play_media`: `media_content_id` is the item's `uri`; its DIDL goes in `extra: {metadata: ...}`. HA `enqueue` values map to the server's modes: `play` = `play_now`, `next` = `next`, `add` = `end`, `replace` = `replace`. Without metadata only plain URIs and stations are expected to work; use `roomencore.play` for the full path.

Use HA's own `media_player.volume_set`, `media_player.join` and `media_player.unjoin` for volume and grouping. There are no duplicate RoomEncore actions.

### `scene.roomencore_<scene>`

One per server scene, named after the scene id slug (`scene.roomencore_evening_jazz` for scene id `evening-jazz`, name "Evening Jazz"). Activating it plays the scene (`POST /scenes/{id}/play`). Scenes are created and edited in the web app, and entities appear or disappear when the server announces `scenes_changed`. Playing a scene does not stop rooms that are not in it. Scene entities are `unavailable` when the server is down.

### `switch.roomencore_<automation>` and `button.roomencore_run_<automation>`

One pair per server automation, named after the automation id slug. The switch turns the automation on or off (`PUT /automations/{id}/enabled`); the button runs it now (`POST /automations/{id}/run`, 202). They appear and disappear on `automations_changed`.

### Location

On setup, and each time the link to the server comes back, the integration sends HA's latitude, longitude and time zone to `PUT /api/v1/settings/location` with `source: "ha"`. Sunrise and sunset triggers use it. A location set by hand in the web app's Settings is kept (the server ignores an `ha` push over a `manual` one).

### Bus events

Server messages are fired on HA's event bus as `roomencore_<type>` with `config_entry_id` added, so HA automations can trigger on them:

| Event | Data |
|---|---|
| `roomencore_automation_ran` | `id`, `name`, `trigger`, `ok`, `error` |
| `roomencore_source_changed` | `group_id`, `room_ids`, `kind` (`tv`, `line_in`, `radio`, `service`), `prev` |
| `roomencore_track_changed` | `group_id`, `room_ids`, `title`, `artist`, `album` |
| `roomencore_playlist_changed` | `ref`: a playlist was edited (items added, moved or removed) |

## Actions

All are `roomencore.<name>`. Fields with `config_entry_id` pick the server when more than one is configured (an entity does it by itself). A server 4xx comes back as a validation error carrying the server's `detail`, for example `no scene called nope`.

Examples use this item (a Sonos favourite, as the library returns it):

```json
{"id": "fav1", "title": "Jazz FM", "subtitle": null, "art_url": null,
 "kind": "favorite", "service": "sonos", "uri": "x-sonosapi-radio:jazz",
 "metadata": "<DIDL-Lite/>", "queueable": true}
```

### Actions that return data

Call with `return_response`.

| Action | Fields | Response |
|---|---|---|
| `roomencore.search` | `query` (required), `kinds` (list of `track`, `album`, `playlist`, `favorite`, `station`), `limit` (1-50), `config_entry_id` | `{"sections": [{"kind": "track", "items": [<item>]}]}` |
| `roomencore.get_queue` | `entity_id` (required, a room) | `{"items": [{"position": 0, "track": {"title": "Song"}}], "total": 1, "queue_version": 3}` |
| `roomencore.get_playlists` | `config_entry_id` | `{"items": [<item>]}` |
| `roomencore.get_favorites` | `config_entry_id` | `{"items": [<item>]}` |

`search` with `query: "miles davis"`, `kinds: ["track", "album"]`, `limit: 5` asks the server for `/api/v1/music/search?q=miles+davis&kinds=track,album&limit=5`. Without `kinds` the server's default applies. Positions are 0-based. `get_queue` reads the queue of the room's group, so Kitchen (a member of the Living Room's group) returns the Living Room group's queue.

### Actions that change things

| Action | Fields | What it sends |
|---|---|---|
| `roomencore.play` | `entity_id` (required); `item` or `uri` (+ optional `metadata`), not both | enqueue with mode `play_now` |
| `roomencore.enqueue` | `entity_id`, `mode` (required: `play`, `next`, `add`, `replace`); `item` or `uri` (+ `metadata`) | enqueue with mode `play_now`, `next`, `end`, `replace` |
| `roomencore.add_to_playlist` | `playlist_id` (required); `item` or `uri` (+ `metadata`); `config_entry_id` | add to a Sonos playlist |
| `roomencore.play_scene` | `scene_id` or `entity_id` (a `scene.roomencore_*` entity); `config_entry_id` | play the scene |
| `roomencore.run_automation` | `automation_id` or `entity_id` (its switch or run button); `config_entry_id` | `POST /automations/{id}/run` |
| `roomencore.set_automation_enabled` | `automation_id` or `entity_id`; `enabled` (required); `config_entry_id` | `PUT /automations/{id}/enabled` |

What the server receives (from `test_services.py`):

```text
roomencore.play         entity_id=media_player.roomencore_kitchen, item=<item>
  POST /api/v1/groups/RINCON_A/queue
  {"uri": "x-sonosapi-radio:jazz", "metadata": "<DIDL-Lite/>", "mode": "play_now"}

roomencore.enqueue      entity_id=media_player.roomencore_living_room, uri="x-file:a", metadata="<d/>", mode="next"
  POST /api/v1/groups/RINCON_A/queue
  {"uri": "x-file:a", "metadata": "<d/>", "mode": "next"}

roomencore.enqueue      ..., uri="x-file:b", mode="replace"
  {"uri": "x-file:b", "metadata": null, "mode": "replace"}

roomencore.add_to_playlist   playlist_id="SQ:12", item=<item>
  POST /api/v1/library/playlists/SQ:12/items
  {"uri": "x-sonosapi-radio:jazz", "metadata": "<DIDL-Lite/>"}

roomencore.play_scene   scene_id="evening-jazz"
  POST /api/v1/scenes/evening-jazz/play
```

Enqueue and scene play are accepted (202) and run in the background. A failure arrives later as an `error` WebSocket event.

## Websocket commands (for cards)

Send these over HA's websocket (`hass.connection` or `hass.callWS`). Any signed-in HA user may call them; the route policy below decides what each user can reach. A card never needs the server URL or token.

### `roomencore/request`

Forward one API request.

```json
{"type": "roomencore/request", "method": "POST", "path": "/api/v1/groups/RINCON_A%3A1/volume", "body": {"volume": 30}}
```

- `method`: `GET`, `POST`, `PUT` or `DELETE`. `path`: starts with `/api/v1/`, with an optional query string, URL-encoded as the server expects. `body` is optional. `entry_id` is optional with one server.
- Result: `{"status": 204, "body": null}`. A server 4xx or 5xx is a result, not an HA error: `{"status": 422, "body": {"detail": "bad query"}}`. `body` is the parsed JSON, or `null`.
- Errors (`success: false`): `forbidden` (not allowed by the policy, or an admin-only route for a non-admin; nothing is sent to the server), `unavailable` (server unreachable), `not_found` (unknown `entry_id`, or several servers and no `entry_id`: message `several RoomEncore servers; pass entry_id`).
- The path is checked as sent and forwarded unchanged. Paths with `..`, encoded dots, slashes or control characters are denied, and `/api/v1/ws` is never forwarded.

### `roomencore/subscribe`

```json
{"type": "roomencore/subscribe"}
```

Replies `success`, then streams HA `event` messages whose `event` is a server WebSocket message. The first is the current state. Unsubscribe with HA's `unsubscribe_events`.

| `event.type` | Shape |
|---|---|
| `state` | `{"type": "state", "state": {"version": 1, "rooms": {...}, "groups": {...}}}` (full snapshot) |
| `queue_changed` | `{"type": "queue_changed", "group_id": "RINCON_A", "queue_version": 4}` |
| `scenes_changed` | `{"type": "scenes_changed"}` |
| `error` | `{"type": "error", "group_id": "RINCON_A", "error": "speaker_error", "detail": "..."}` for a failed enqueue or scene play |
| `status` | `{"type": "status", "status": "closed"}` or `"open"`: the integration's link to the server dropped or came back. After `open` a fresh `state` follows. If the server is down when you subscribe, `closed` follows the first `state`. |

The stream survives integration reloads: you get `closed`, `open`, then `state`.

### `roomencore/info`

```json
{"type": "roomencore/info"}
```

Result: `{"art_key": "<random string, 32+ chars>", "entry_id": "<config entry id>"}`. The art key unlocks speaker artwork only; the token is never included.

### Speaker artwork

`GET /api/roomencore/art?u=<speaker art URL>&key=<art_key>`. Needed because an `<img>` cannot send HA's bearer header. The key comes from `roomencore/info` and only unlocks speaker art (the server refuses any other URL). Art from an https CDN loads directly.

## Route policy

What `roomencore/request` may reach (copied from `custom_components/roomencore/policy.py`). Paths are after `/api/v1`. `ID` is one path segment, `N` is digits. Anything not listed is denied (403 `forbidden`), including routes added later until they are listed. Query strings are allowed only with the listed keys, each at most once.

| Method | Path | Who | Query keys |
|---|---|---|---|
| GET | `/state` | any user | none |
| POST | `/groups/ID/play`, `pause`, `next`, `previous`, `seek`, `volume`, `play-mode` | any user | none |
| POST | `/rooms/ID/volume`, `mute`, `ungroup` | any user | none |
| PUT | `/groups` | any user | none |
| GET | `/groups/ID/queue` | any user | `offset`, `limit` |
| POST | `/groups/ID/queue` | any user | none |
| DELETE | `/groups/ID/queue` | any user | none |
| DELETE | `/groups/ID/queue/N` | any user | none |
| POST | `/groups/ID/queue/move` | any user | none |
| POST | `/groups/ID/queue/N/play` | any user | none |
| GET | `/music/search` | any user | `q`, `kinds`, `limit` |
| GET | `/music/albums/ID/ID` | any user | none |
| GET | `/music/services` | any user | none |
| POST | `/music/services/ID/link` | HA admin | none |
| POST | `/music/services/ID/link/complete` | HA admin | none |
| GET | `/library/favorites` | any user | none |
| GET | `/library/playlists` | any user | none |
| POST | `/library/playlists` | any user | none |
| GET | `/library/playlists/ID/items` | any user | `offset`, `limit` |
| POST | `/library/playlists/ID/items` | any user | none |
| GET | `/scenes` | any user | none |
| POST | `/scenes` | HA admin | none |
| PUT | `/scenes/ID` | HA admin | none |
| DELETE | `/scenes/ID` | HA admin | none |
| POST | `/scenes/ID/play` | any user | none |

The card hides admin-only controls when `hass.user.is_admin` is false.

## Server REST API summary

Base `/api/v1`, `Authorization: Bearer <token>` on everything except `/health`. Positions are 0-based, volumes 0-100. Errors are `{"error": <code>, "detail": <text>}` with these codes: `not_found` (404), `invalid_request` (400), `needs_link` (409), `speaker_error` (502), `busy` (503), `internal_error` (500). Bad input is 422, a bad token is 401 `{"error": "unauthorized"}`. IDs in paths must be URL-encoded (`RINCON_A:1` becomes `RINCON_A%3A1`).

| Route | Body | Response |
|---|---|---|
| `GET /health` (no token) | | `{"status": "ok", "version": "..."}` |
| `GET /state` | | `{"version", "rooms": {id: room}, "groups": {id: group}}` |
| `POST /groups/{g}/play` `pause` `next` `previous` | | 204 |
| `POST /groups/{g}/seek` | `{"position_s": 12}` | 204 |
| `POST /groups/{g}/volume` | `{"volume": 30}` | 204 |
| `POST /groups/{g}/play-mode` | `{"shuffle"?: bool, "repeat"?: "off"/"all"/"one"}` | 204 |
| `POST /rooms/{r}/volume` | `{"volume": 25}` | 204 |
| `POST /rooms/{r}/mute` | `{"muted": true}` | 204 |
| `PUT /groups` | `{"coordinator_id", "member_ids": [...]}` | `{"group_id": "RINCON_A"}` |
| `POST /rooms/{r}/ungroup` | | 204 |
| `GET /groups/{g}/queue?offset&limit` | | `{"items": [{"position", "track"}], "total", "queue_version"}` |
| `POST /groups/{g}/queue` | `{"uri", "metadata"?, "mode": "play_now"/"next"/"end"/"replace"}` | 202 `{"accepted": true}` |
| `DELETE /groups/{g}/queue` | | 204 |
| `DELETE /groups/{g}/queue/{pos}` | | 204 |
| `POST /groups/{g}/queue/move` | `{"from_position", "to_position"}` | 204 |
| `POST /groups/{g}/queue/{pos}/play` | | 204 |
| `GET /music/search?q&kinds&limit` | | `{"sections": [{"kind", "items": [item]}]}` (kinds default `track,album,playlist`; unknown kind is 422) |
| `GET /music/albums/{service}/{album_id}` | | `{"album": item, "tracks": [item]}` |
| `GET /music/services` | | `[{"name", "kind": "smapi"/"catalogue", "linked"}]` |
| `POST /music/services/{name}/link` | | `{"url": "..."}` |
| `POST /music/services/{name}/link/complete` | | `{"linked": true}` |
| `GET /library/favorites` | | `{"items": [item]}` |
| `GET /library/playlists` | | `{"items": [item]}` |
| `POST /library/playlists` | `{"title"}` | 201 `{"id"}` |
| `GET /library/playlists/{id}/items?offset&limit` | | `{"items": [item], "total"}` |
| `POST /library/playlists/{id}/items` | `{"uri", "metadata"?}` or `{"group_id", "queue_position"}` | 204 |
| `GET /scenes` | | `[scene]` |
| `POST /scenes` | scene without `id` | 201 scene |
| `PUT /scenes/{id}` | scene without `id` | scene |
| `DELETE /scenes/{id}` | | 204 |
| `POST /scenes/{id}/play` | | 202 `{"accepted": true}` |

A scene (from `test_scene.py`):

```json
{"id": "evening-jazz", "name": "Evening Jazz", "coordinator_room_id": "RINCON_A",
 "rooms": [{"room_id": "RINCON_A", "volume": 20}], "source": null,
 "shuffle": false, "repeat": "off"}
```

`source` is a favourite or playlist item, or `null` to only group the rooms and set volumes.

A room in `state` (from `test_media_player.py`):

```json
{"id": "RINCON_A", "name": "Living Room", "model": "One", "ip": "10.0.0.5", "available": true,
 "volume": 25, "muted": false, "group_id": "RINCON_A"}
```

A group:

```json
{"id": "RINCON_A", "coordinator_id": "RINCON_A", "member_ids": ["RINCON_A", "RINCON_B"],
 "name": "Living Room + 1", "playback": "playing", "volume": 30, "muted": false,
 "track": {"title": "Song", "artist": "Band", "album": "Record", "art_url": "http://10.0.0.5:1400/getaa?s=1&u=x-sonos-spotify%3atrack",
           "duration_s": 200, "uri": "x-sonos-spotify:track", "service": "spotify"},
 "position_s": 12, "position_at": 1700000000.0, "queue_position": 0,
 "queue_version": 1, "shuffle": false, "repeat": "off"}
```

`playback` is `playing`, `paused`, `stopped` or `transitioning`; `track` is `null` when nothing is loaded.

## Minimal example card

Lists the Sonos favourites with `roomencore/request` and plays one on the Kitchen with `roomencore.play`. Save as a JS resource and use `type: custom:favourites-card`.

```js
class FavouritesCard extends HTMLElement {
  setConfig(config) { this.config = config; }
  set hass(hass) {
    this._hass = hass;
    if (this._started) return;
    this._started = true;
    hass.callWS({type: "roomencore/request", method: "GET", path: "/api/v1/library/favorites"})
      .then(({body}) => this.render(body.items));
  }
  render(items) {
    this.innerHTML = "<ha-card><ul></ul></ha-card>";
    const ul = this.querySelector("ul");
    for (const item of items) {
      const li = document.createElement("li");
      li.textContent = item.title;
      li.onclick = () => this._hass.callService("roomencore", "play", {
        entity_id: this.config.entity_id || "media_player.roomencore_kitchen", item});
      ul.append(li);
    }
  }
}
customElements.define("favourites-card", FavouritesCard);
```

## Small cards

Four small dashboard cards ship in the same `roomencore-panel.js` resource as the panel, so one resource covers them all. They share one connection to the server (through the integration's websocket commands) and each shows one room. The room is the one behind `entity` if set, else the room named by `room` (case-insensitive), else the group that is playing, else the first group. Unhandled actions (linking a service, adding to a playlist, group editing) show "Open RoomEncore to do that".

| Option | Meaning |
| --- | --- |
| `entity` | A RoomEncore `media_player.` entity; its room is shown. |
| `room` | A room name, used when `entity` is not set. |
| `entry_id` | The integration entry to use, if you have more than one. |

Now playing (`roomencore-now-playing`): art, title, transport and volume. Tapping the card opens the full now-playing sheet; when nothing is playing it shows "Nothing playing in <room>".

```yaml
type: custom:roomencore-now-playing
entity: media_player.roomencore_kitchen
```

Queue (`roomencore-queue`): the room's queue, scrolling inside `height` pixels (default 420).

```yaml
type: custom:roomencore-queue
room: Kitchen
height: 420
```

Search (`roomencore-search`): search music and play it in the room.

```yaml
type: custom:roomencore-search
room: Kitchen
```

Playlist (`roomencore-playlist`): one playlist, matched by `playlist` against its id or title (case-insensitive). Without `playlist` the card lists your playlists to pick from.

```yaml
type: custom:roomencore-playlist
room: Kitchen
playlist: Road trip
```

## Releasing

Release checklist addition: bump `custom_components/roomencore/manifest.json` and `MIN_SERVER` (`custom_components/roomencore/const.py`) alongside the five existing version files.

Pushing a `v*` tag runs CI. The `image` job publishes the server image. The `release` job builds the card (`npm ci && npm run build`, which writes the git-ignored `custom_components/roomencore/www/roomencore-panel.js`), zips the contents of `custom_components/roomencore/` as `roomencore.zip` (`manifest.json` at the zip's root, as HACS requires) and attaches it to the GitHub release for the tag, creating the release if there is none. `hacs.json` tells HACS to install that zip.
