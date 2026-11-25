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

## Blueprints

The presence blueprint turns away mode on and off from who is home. It counts the `person` entities in a zone (`zone.home` by default). When the count drops to zero and stays there for the delay, it turns on `switch.roomencore_away_mode` and can run a "leaving" automation. When someone comes back and away mode is on, it turns the switch off and can run an "arriving" automation (a short absence that never turned away mode on does nothing). A failed run (server down, deleted button) does not stop the switch from changing. Needs Home Assistant 2024.10 or newer. Presence stays in Home Assistant; RoomEncore only gets the switch and the run buttons. Manual runs ignore away mode.

[![Open your Home Assistant instance and show the blueprint import dialog](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FErlendLarsen%2FRoomEncore%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Froomencore%2Fpresence_away_mode.yaml)

To install by hand, copy `blueprints/automation/roomencore/presence_away_mode.yaml` to `config/blueprints/automation/roomencore/` and reload automations.

| Input | Default | What it does |
|---|---|---|
| `home_zone` | `zone.home` | The zone whose `person` count decides who is home |
| `leave_delay` | 10 minutes | How long the zone must stay empty before leaving runs |
| `away_switch` | `switch.roomencore_away_mode` | The away mode switch to turn on and off |
| `leave_automation` | none | Optional `button.roomencore_run_*` to press when the house empties |
| `arrive_automation` | none | Optional `button.roomencore_run_*` to press when someone arrives |

Recipe:

1. In the RoomEncore web app, make a "Leaving" automation, for example ungroup all rooms or stop playback.
2. Make a "Welcome home" automation, for example play a scene in the kitchen.
3. Create an automation from the blueprint and pick their `button.roomencore_run_*` entities as `leave_automation` and `arrive_automation`.

Known gaps:

- Guests are not `person` entities, so a house with only guests counts as empty.
- One zone only. People tracked outside `person` entities are ignored.
- A restart or automation reload loses the delay timer. If Home Assistant restarts while nobody is home, away mode turns on at startup, with no delay. A reload does not re-check.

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
| `roomencore.get_media` | `entity_id`, `sections`, `limit` (1-50), `config_entry_id` | `{"sections": [{"id", "title", "items": [<media item with cover>]}]}`; see [Media lists for dashboards](#media-lists-for-dashboards) |

`search` with `query: "miles davis"`, `kinds: ["track", "album"]`, `limit: 5` asks the server for `/api/v1/music/search?q=miles+davis&kinds=track,album&limit=5`. Without `kinds` the server's default applies. Positions are 0-based. `get_queue` reads the queue of the room's group, so Kitchen (a member of the Living Room's group) returns the Living Room group's queue.

### Actions that change things

| Action | Fields | What it sends |
|---|---|---|
| `roomencore.play` | `entity_id` (required); `item` (with a `ref` or a `uri`) or `uri` (+ optional `metadata`), not both | enqueue with mode `play_now`; an item with a `ref` goes to `/queue/items` |
| `roomencore.enqueue` | `entity_id`, `mode` (required: `play`, `next`, `add`, `replace`); `item` (with a `ref` or a `uri`) or `uri` (+ `metadata`) | enqueue with mode `play_now`, `next`, `end`, `replace` |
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
| GET | `/media` | any user | `sections`, `limit`, `room_id` |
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
| `GET /media?sections&limit&room_id` | | `{"sections": [{"id", "title", "items": [media item], "error"?}]}` (see [Media lists for dashboards](#media-lists-for-dashboards)) |
| `POST /groups/{g}/queue/items` | `{"ref", "mode"?: "play_now"/"next"/"end"/"replace"}` | 202 `{"accepted": true}` |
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

Five small dashboard cards ship in the same `roomencore-panel.js` resource as the panel, so one resource covers them all. They share one connection to the server (through the integration's websocket commands) and each shows one room. The room is the one behind `entity` if set, else the room named by `room` (case-insensitive), else the group that is playing, else the first group. Unhandled actions (linking a service, adding to a playlist, group editing) show "Open RoomEncore to do that".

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

## Media lists for dashboards

One call returns favourites, playlists, recent plays and suggestions, each item ready to play and (through Home Assistant) with a cover image an https dashboard can load. Three ways to use it: the server route `GET /api/v1/media`, the response action `roomencore.get_media`, and the card `custom:roomencore-media`. Needs server 0.10.0 or newer (the integration's `MIN_SERVER` is 0.10.0).

### `GET /api/v1/media`

| Query | Type | Default | Meaning |
|---|---|---|---|
| `sections` | comma list | `favorites,playlists,recent` | Any of `favorites`, `playlists`, `recent`, `suggestions`. Order is kept, duplicates and blanks are dropped. |
| `limit` | integer 1-50 | `12` | Items per section. |
| `room_id` | string | none | Narrows `recent` and `suggestions` to that room, like `/history/recent`. An unknown room gives empty lists. `favorites` and `playlists` ignore it. |

```bash
curl -s -H "Authorization: Bearer <token>" \
  "http://<server>:8584/api/v1/media?sections=favorites,recent&limit=6"
```

Reply (shortened):

```json
{"sections": [
  {"id": "favorites", "title": "Favourites", "items": [
    {"id": "fav1", "title": "Jazz FM", "subtitle": null, "art_url": "http://10.0.0.5:1400/getaa?s=1&u=x-sonosapi-radio%3ajazz",
     "kind": "favorite", "service": "sonos", "uri": "x-sonosapi-radio:jazz", "metadata": "<DIDL-Lite/>",
     "queueable": true, "raw_ref": "sonos:raw:<base64 of uri>"}]},
  {"id": "recent", "title": "Recently played", "items": [
    {"ref": "spotify:album:abc", "kind": "album", "title": "Kind of Blue", "subtitle": "Miles Davis",
     "art_url": "https://i.scdn.co/image/x", "duration_s": null, "playable": true, "browsable": true,
     "editable": false, "provider": "spotify"}]}
]}
```

A section whose lookup fails or takes longer than 5 seconds does not fail the call. It comes back as `{"id": "recent", "title": "Recently played", "items": [], "error": "unavailable"}` and the other sections are intact.

Section fields:

| Field | Type | Present | Meaning |
|---|---|---|---|
| `id` | string | always | `favorites`, `playlists`, `recent` or `suggestions`. |
| `title` | string | always | Fixed English label: `Favourites`, `Playlists`, `Recently played`, `Usually played now`. |
| `items` | list | always | At most `limit` items. Empty when there is nothing, or on error. |
| `error` | string | only on failure | `"unavailable"`. |

Item fields. The item is a plain Sonos item in `favorites` and `playlists`, and a music-service item in `recent` and `suggestions`, so the fields differ by section. Treat unknown fields as ignorable.

| Field | Type | Present | Meaning |
|---|---|---|---|
| `title` | string | always | Display title. |
| `subtitle` | string or null | always | Artist, owner or similar. |
| `art_url` | string or null | always | Cover URL as the server has it. Often `http://<speaker>:1400/...`, which an https page cannot load; use `cover` from the HA action instead. |
| `kind` | string | always | `favorite`, `playlist`, `album`, `track`, `station`, ... |
| `ref` | string | when a music provider recognises the item (always in `recent` and `suggestions`; in `favorites` and `playlists` only when recognised) | Stable id such as `spotify:album:abc`. Preferred way to play. |
| `raw_ref` | string | `favorites` and `playlists` without a `ref` | `sonos:raw:<base64 of uri>`. Accepted when adding to a Sonos playlist, not a `ref` for playing: play such an item by `uri`. |
| `uri` | string | `favorites` and `playlists` | Sonos URI. Missing in `recent` and `suggestions`. |
| `metadata` | string or null | `favorites` and `playlists` | DIDL XML to send with `uri`. |
| `queueable` | boolean | `favorites` and `playlists` | `false` for radio stations and similar: they can only be played with `play_now`. |
| `id`, `service` | string | `favorites` and `playlists` | Sonos item id and service name. |
| `playable`, `browsable`, `editable`, `duration_s`, `provider`, `entry_id` | various | `recent` and `suggestions` | Music-service item fields. `entry_id` only when set. The history extras `played_at`, `rooms` and `score` are removed. |

Errors:

| Case | Result |
|---|---|
| Unknown section name (`sections=foo`) | 422 `{"detail": "unknown section: foo"}` style validation error. |
| `limit` below 1 or above 50, or not a number | 422. |
| Missing or wrong token | 401 `{"error": "unauthorized"}`. |
| Server older than 0.10.0 | 404 (no such route). The integration refuses to set up against such a server and raises a repair issue. |

### Playing an item

Pick the route from what the item has. `{g}` is a group id from `/state` (a room's `group_id`), URL-encoded.

1. The item has a `ref`: `POST /api/v1/groups/{g}/queue/items` with `{"ref": "spotify:album:abc", "mode": "play_now"}`.
2. Otherwise it has a `uri`: `POST /api/v1/groups/{g}/queue` with `{"uri": "...", "metadata": "<DIDL-Lite/>", "mode": "play_now"}`.

`mode` is `play_now`, `next`, `end` or `replace`. Both return 202 `{"accepted": true}` and run in the background; a failure arrives as an `error` WebSocket event. An item with `"queueable": false` (a radio station) works only with `play_now`. An item with neither `ref` nor `uri` cannot be played (`raw_ref` does not count).

### `roomencore.get_media`

Response action. Call with `return_response`.

| Field | Required | Meaning |
|---|---|---|
| `entity_id` | no | One `media_player.roomencore_*`. Tailors `recent` and `suggestions` to that room (sent as `room_id`). |
| `sections` | no | List of `favorites`, `playlists`, `recent`, `suggestions`. Default: favorites, playlists and recent. |
| `limit` | no | 1-50 items per section. Default 12. |
| `config_entry_id` | with several servers | Which server. |

The response is the server reply above, with one extra field on every item:

| Field | Type | Meaning |
|---|---|---|
| `cover` | string or null | An `https:` `art_url` is passed through. An `http:` speaker URL becomes `/api/roomencore/art?u=<encoded>&key=<art key>`, a path on your HA that loads on any dashboard. `null` when there is no art. `art_url` stays as it is. Only the art key is in the URL, never a token. |

Example response (`return_response`, shortened):

```json
{"sections": [{"id": "favorites", "title": "Favourites", "items": [
  {"id": "fav1", "title": "Jazz FM", "subtitle": null, "art_url": "http://10.0.0.5:1400/getaa?s=1",
   "cover": "/api/roomencore/art?u=http%3A%2F%2F10.0.0.5%3A1400%2Fgetaa%3Fs%3D1&key=<art key>",
   "kind": "favorite", "service": "sonos", "uri": "x-sonosapi-radio:jazz", "metadata": "<DIDL-Lite/>",
   "queueable": true, "raw_ref": "sonos:raw:<base64 of uri>"}]}]}
```

Pass an item as it is to `roomencore.play` or `roomencore.enqueue` as `item` (extra keys such as `cover` are ignored). With a `ref` the integration posts to `/queue/items`; otherwise to `/queue`. An item with neither is rejected ("an item needs a ref or a uri"). `add_to_playlist` still needs a `uri`, so a ref-only item there fails with "this action needs an item with a uri, not just a ref".

Script: fetch favourites and play the first on the Kitchen.

```yaml
script:
  play_first_favourite:
    sequence:
      - action: roomencore.get_media
        data:
          sections: [favorites]
          limit: 1
        response_variable: media
      - action: roomencore.play
        data:
          entity_id: media_player.roomencore_kitchen
          item: "{{ media.sections[0]['items'][0] }}"
```

Template and button-card: use `cover` as the image. A template sensor cannot call an action, so call it from a script or automation and keep the result in a trigger-based template:

```yaml
template:
  - triggers:
      - trigger: time_pattern
        minutes: "/15"
    actions:
      - action: roomencore.get_media
        data: {sections: [favorites], limit: 8}
        response_variable: media
    sensor:
      - name: RoomEncore favourites
        state: "{{ media.sections[0]['items'] | count }}"
        attributes:
          items: "{{ media.sections[0]['items'] | map(attribute='title') | list }}"
          covers: "{{ media.sections[0]['items'] | map(attribute='cover') | list }}"
```

```yaml
type: custom:button-card
entity: sensor.roomencore_favourites
show_entity_picture: true
entity_picture: "[[[ return entity.attributes.covers[0]; ]]]"
name: "[[[ return entity.attributes.items[0]; ]]]"
tap_action:
  action: perform-action
  perform_action: roomencore.play
  data:
    entity_id: media_player.roomencore_kitchen
    item:
      uri: x-sonosapi-radio:jazz
      metadata: "<DIDL-Lite/>"
```

Keep trigger-based template attributes small (titles and covers, not DIDL), since large attributes bloat the recorder. A `cover` path loads from the same HA origin, so it works behind https.

Errors: a bad `sections` entry or a `limit` outside 1-50 is a validation error before anything is sent. An `entity_id` that is not a RoomEncore media player is a validation error. A section the server could not build comes back with `items: []` and `"error": "unavailable"`; check it before using `items`. A server older than 0.10.0 answers 404, shown as a RoomEncore server error.

### Card `custom:roomencore-media`

A grid of cover tiles per section. Tap a tile to play it now in the card's room, by `ref` when it has one, otherwise by `uri`. Stations stay in the grid. It loads when the card appears and again when it is reconnected to the page, with no polling. Missing covers show an icon; an empty section shows "Nothing here yet" and a failed one "Couldn't load".

| Option | Default | Meaning |
|---|---|---|
| `entity` | none | A RoomEncore `media_player.` entity; its room plays the tap and narrows `recent` and `suggestions`. The code also accepts `room` (a room name) like the other small cards, see the table above. |
| `room` | none | Room name, used when `entity` is not set. |
| `entry_id` | none | Integration entry, if you have more than one. |
| `sections` | `[favorites]` | List of `favorites`, `playlists`, `recent`, `suggestions`. Unknown names are ignored. |
| `limit` | `12` | Items per section, 1-50. |
| `columns` | `4` | Tiles per row, 2-8. |
| `title` | the section's title | Heading; used only when exactly one section is shown. |

```yaml
type: custom:roomencore-media
entity: media_player.roomencore_kitchen
sections: [favorites, recent]
limit: 8
columns: 4
```

## Releasing

Release checklist addition: bump `custom_components/roomencore/manifest.json` and `MIN_SERVER` (`custom_components/roomencore/const.py`) alongside the five existing version files.

Pushing a `v*` tag runs CI. The `image` job publishes the server image. The `release` job builds the card (`npm ci && npm run build`, which writes the git-ignored `custom_components/roomencore/www/roomencore-panel.js`), zips the contents of `custom_components/roomencore/` as `roomencore.zip` (`manifest.json` at the zip's root, as HACS requires) and attaches it to the GitHub release for the tag, creating the release if there is none. `hacs.json` tells HACS to install that zip.
