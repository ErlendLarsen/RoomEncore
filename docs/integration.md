# RoomEncore Home Assistant integration

Reference for building automations and dashboard cards on top of the `roomencore` integration (`custom_components/roomencore/`, HA 2026.10+). Every example below is taken from the integration's tests (`integration-tests/tests/`).

The integration talks to one RoomEncore server per config entry: REST with the server token, plus one live WebSocket. It forwards; the server decides. The token never reaches the browser.

- Install and discovery: see the [install guide](guides/install.md). With the add-on, HA shows the discovered server and you confirm it. Otherwise enter the server URL and token.
- `entry_id` / `config_entry_id` is optional everywhere when exactly one server is configured, and required when more than one RoomEncore server is configured. The card (`custom:roomencore-panel`) then needs `entry_id: <config entry id>` in its config; without it the websocket commands fail with `not_found` ("several RoomEncore servers; pass entry_id") and the card stays offline.
- Advertised host: the add-on announces `127.0.0.1` by default (`ROOMENCORE_ADVERTISE_HOST` overrides). When the add-on has `certfile`/`keyfile` it serves HTTP and HTTPS on the same port, still announces `"ssl": true`, and the integration connects with `https://` without verifying the certificate (it names the public host, not the announced address). URLs you enter yourself are always verified.
- Discovery payload (Supervisor, service `roomencore`): `{"host": "127.0.0.1", "port": 8584, "token": "<api token>", "ssl": false}`. A newer token or a changed `ssl` for a known host:port updates that entry and reloads it.

## Entities

### `media_player.roomencore_<speaker>`

One per speaker, named after the speaker (`media_player.roomencore_living_room`, `media_player.roomencore_kitchen`). These ids are separate from the core Sonos integration's, so both can run together. The device is the speaker (identifier `("roomencore", speaker_id)`, manufacturer "Sonos", model from the speaker). Updates are pushed (about 1 s). The entity is `unavailable` when the server is unreachable or the speaker is offline.

A speaker's transport controls its whole group, as in the Sonos app. Volume and mute are per speaker.

| State | Meaning |
|---|---|
| `playing`, `paused` | group playback |
| `idle` | stopped |
| `buffering` | transitioning |

Attributes (Kitchen is in the Living Room's group; example from `test_media_player.py`):

| Attribute | Example | Notes |
|---|---|---|
| `volume_level` | `0.25` | speaker volume 0-100 divided by 100 |
| `is_volume_muted` | `false` | |
| `media_title` / `media_artist` / `media_album_name` | `Song` / `Band` / `Record` | from the group's current track. Radio: station name, and "Artist – Song" from the stream. Podcast: episode title and show name. Neither has an album |
| `media_duration`, `media_position` | `200`, `12` | seconds |
| `entity_picture` | | track art; speaker art goes through HA's image proxy |
| `group_members` | `["media_player.roomencore_living_room", "media_player.roomencore_kitchen"]` | speaker entities in the group |
| `shuffle` | `false` | |
| `repeat` | `off` | `off`, `all` or `one` |
| `audio_format` | `["Dolby Atmos"]` | the group's format badges (`Dolby Atmos`, `Dolby Digital`, `Multichannel PCM`, `Stereo PCM`, `Lossless`, `Hi-Res`); `[]` when the format is known but has no badge; `null` when unknown. The full object is `audio_format` in [`GET /state`](api.md#get-apiv1state). |

Supported features: play, pause, stop (same as pause), next, previous, seek, volume set, volume step, mute, shuffle, repeat, grouping (`media_player.join` / `unjoin`), play media, enqueue. While a station or podcast episode plays outside the queue, next and previous are left out.

`media_player.play_media`: `media_content_id` is the item's `uri`; its DIDL goes in `extra: {metadata: ...}`. HA `enqueue` values map to the server's modes: `play` = `play_now`, `next` = `next`, `add` = `end`, `replace` = `replace`. Without metadata only plain URIs and stations are expected to work; use `roomencore.play` for the full path.

Use HA's own `media_player.volume_set`, `media_player.join` and `media_player.unjoin` for volume and grouping. There are no duplicate RoomEncore actions.

### `scene.roomencore_<scene>`

One per server scene, named after the scene id slug (`scene.roomencore_evening_jazz` for scene id `evening-jazz`, name "Evening Jazz"). Activating it plays the scene (`POST /scenes/{id}/play`). Scenes are created and edited in the web app, and entities appear or disappear when the server announces `scenes_changed`. Playing a scene does not stop speakers that are not in it. Scene entities are `unavailable` when the server is down.

### `switch.roomencore_<automation>` and `button.roomencore_run_<automation>`

One pair per server automation, named after the automation id slug. The switch turns the automation on or off (`PUT /automations/{id}/enabled`); the button runs it now (`POST /automations/{id}/run`, 202). They appear and disappear on `automations_changed`.

### `switch.roomencore_party`

On means a party is running ([Party guide](guides/party.md)). It reads `GET /party` at setup, on every `party_changed` event and each time the link to the server comes back; it is `unknown` until the first read works and `unavailable` while the server is down.

- **Turn on** starts a party with `PUT /party`. It reuses the last party's settings (`group_id`, `service`, `approval`, `max_waiting`, `max_total`), which it keeps across Home Assistant restarts. With none saved, it uses the first speaker and the first music service that is connected and can search (added Sonos services are skipped), with the server's defaults (approval on, 3 songs waiting, no total cap). When the saved speaker no longer exists (speakers were regrouped), it uses the first speaker. With no speaker or no searchable service, the action fails with an error and nothing is sent. Turning it on while a party runs applies those settings to it; guests stay.
- **Turn off** ends the party with `DELETE /party` (guests and requests are forgotten).

| Attribute | Type | Meaning |
| --- | --- | --- |
| `join_url` | string or null | The link guests open (the QR in the party card). `null` with no party. |
| `pending` | integer | Requests waiting for approval. |
| `guests` | integer | Guests who joined, blocked ones included. |

```yaml
# Tell the host when songs wait for approval.
alias: Party songs waiting
triggers:
  - trigger: state
    entity_id: switch.roomencore_party
    attribute: pending
conditions:
  - condition: template
    value_template: "{{ (trigger.to_state.attributes.pending | int(0)) > 0 }}"
actions:
  - action: notify.notify
    data:
      message: "{{ trigger.to_state.attributes.pending }} songs wait for approval"
```

The switch calls the server with the integration's own token, so any Home Assistant user who may use the switch can start and end a party. The card and `roomencore/request` follow the route policy below instead, where starting, changing and ending a party need an HA admin.

### Location

On setup, and each time the link to the server comes back, the integration sends HA's latitude, longitude and time zone to `PUT /api/v1/settings/location` with `source: "ha"`. Sunrise and sunset triggers use it. A location set by hand in the web app's Settings is kept (the server ignores an `ha` push over a `manual` one).

### Bus events

Server messages are fired on HA's event bus as `roomencore_<type>` with `config_entry_id` added, so HA automations can trigger on them:

| Event | Data |
|---|---|
| `roomencore_automation_ran` | `id`, `name`, `trigger`, `ok`, `error` |
| `roomencore_source_changed` | `group_id`, `speaker_ids`, `kind` (`tv`, `line_in`, `radio`, `service`), `prev` |
| `roomencore_track_changed` | `group_id`, `speaker_ids`, `title`, `artist`, `album` |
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

1. In the RoomEncore web app, make a "Leaving" automation, for example ungroup all speakers or stop playback.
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
| `roomencore.get_queue` | `entity_id` (required, a speaker) | `{"items": [{"position": 0, "track": {"title": "Song"}}], "total": 1, "queue_version": 3}` |
| `roomencore.get_playlists` | `config_entry_id` | `{"items": [<item>]}` |
| `roomencore.get_favorites` | `config_entry_id` | `{"items": [<item>]}` |
| `roomencore.get_media` | `entity_id`, `sections`, `limit` (1-50), `config_entry_id` | `{"sections": [{"id", "title", "items": [<media item with cover>]}]}`; see [Media lists for dashboards](#media-lists-for-dashboards) |

`search` with `query: "miles davis"`, `kinds: ["track", "album"]`, `limit: 5` asks the server for `/api/v1/music/search?q=miles+davis&kinds=track,album&limit=5`. Without `kinds` the server's default applies. Positions are 0-based. `get_queue` reads the queue of the speaker's group, so Kitchen (a member of the Living Room's group) returns the Living Room group's queue.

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
| `state` | `{"type": "state", "state": {"version": 1, "speakers": {...}, "groups": {...}}}` (full snapshot) |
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
| POST | `/speakers/ID/volume`, `mute`, `ungroup` | any user | none |
| PUT | `/groups` | any user | none |
| GET | `/groups/ID/queue` | any user | `offset`, `limit` |
| POST | `/groups/ID/queue` | any user | none |
| DELETE | `/groups/ID/queue` | any user | none |
| DELETE | `/groups/ID/queue/N` | any user | none |
| POST | `/groups/ID/queue/move` | any user | none |
| POST | `/groups/ID/queue/N/play` | any user | none |
| POST | `/groups/ID/radio` | any user | none |
| GET | `/music/search` | any user | `q`, `kinds`, `limit` |
| GET | `/music/albums/ID/ID` | any user | none |
| GET | `/music/items/ID/links` | any user | none |
| GET | `/music/artists/ID` | any user | none |
| GET | `/music/services` | any user | none |
| POST | `/music/services/ID/link` | HA admin | none |
| POST | `/music/services/ID/link/complete` | HA admin | none |
| GET | `/music/catalog` | any user | none |
| POST, DELETE | `/music/catalog/N` | HA admin | none |
| GET | `/settings/home/pins` | any user | none |
| PUT | `/settings/home/pins/ID` | HA admin | none |
| POST | `/settings/home/pins/ID/items` | HA admin | none |
| DELETE | `/settings/home/pins/ID/items` | HA admin | `ref` |
| GET | `/media` | any user | `sections`, `limit`, `speaker_id` |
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
| GET | `/party` | any user | none |
| PUT | `/party` | HA admin | none |
| DELETE | `/party` | HA admin | none |
| POST | `/party/code` | HA admin | none |
| POST | `/party/requests/N/approve`, `reject` | any user | none |
| DELETE | `/party/requests/N` | any user | none |
| PUT | `/party/guests/N` | any user | none |

Pairing (`/pairing*`), `POST /party/join` and the guest routes (`/guest/*`) are never reachable through Home Assistant.

The card hides admin-only controls when `hass.user.is_admin` is false.

## Server REST API summary

The server REST API and the websocket stream are documented in [api.md](api.md), with request and response shapes, field tables and error cases. The same API as a generated OpenAPI file is in [api/openapi.json](api/openapi.json).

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

Nine small dashboard cards ship in the same `roomencore-panel.js` resource as the panel, so one resource covers them all. They share one connection to the server (through the integration's websocket commands) and each shows one speaker (the media and party cards below included). The starting speaker is the one behind `entity` if set, else the speaker named by `speaker` (case-insensitive), else the group that is playing, else the first group. (The party card takes no `entity` or `speaker`.) A button at the top of every small card names the shown group and switches the card to another group, until the page reloads (the card follows that group's coordinator through regrouping; if it disappears, the configured speaker shows again). Switching calls no server route. `show_selector: false` hides the button. Unhandled actions (linking a service, adding to a playlist, group editing) show "Open RoomEncore to do that".

| Option | Meaning |
| --- | --- |
| `entity` | A RoomEncore `media_player.` entity; its speaker is shown. |
| `speaker` | A speaker name, used when `entity` is not set. |
| `entry_id` | The integration entry to use, if you have more than one. |
| `show_selector` | `false` hides the speaker button at the top (default `true`). |
| `pill` | The `name` of a pill card to follow. The card hides its own button. Must be non-empty text. |

Now playing (`roomencore-now-playing`): art, title, transport and volume. Tapping the card opens the full now-playing sheet, which shows the format badges (such as "Dolby Atmos" or "Hi-Res") as small chips under the title when the format is known; when nothing is playing it shows "Nothing playing in <speaker>".

```yaml
type: custom:roomencore-now-playing
entity: media_player.roomencore_kitchen
```

Room player (`roomencore-player`): cover, title, artist (" · paused"), "Grouped with …" naming the other speakers, previous, play, next and a volume slider. The slider changes only this card's speaker, also in a group, and then shows its name. Tapping the cover or title opens the now-playing sheet. On the TV input it shows "TV sound" without transport buttons. With nothing playing the card stays, showing "Nothing playing" and the play button.

```yaml
type: custom:roomencore-player
entity: media_player.roomencore_kitchen
```

Speaker volumes (`roomencore-volume`): every speaker (the shown group first, then playing ones, then the rest, each by name) with its volume as the row's slider (offline ones dimmed), and the title of what another group is playing. The shown group's speakers are highlighted. Each row's link button adds the speaker to that group or removes it (`PUT /api/v1/groups`; the last member can't be removed); the card stays on its speaker, or on the group you are editing if you remove that speaker. With two or more members, **All**, above the rows, sets the group volume. With only one speaker there are no link buttons.

```yaml
type: custom:roomencore-volume
entity: media_player.roomencore_kitchen
```

#### Speaker button card

`roomencore-pill` is only the speaker button. Cards with `pill: <name>` follow it and hide their own button.

| Option | Default | Meaning |
|---|---|---|
| `name` | required | What linked cards put in `pill`. Missing or empty is a card error ("name is required"). |
| `entity`, `speaker` | none | Where the pill starts, until someone picks; else the playing group, else the first. |
| `entry_id` | none | Integration entry, if you have more than one. |

```yaml
type: custom:roomencore-pill
name: downstairs
entity: media_player.roomencore_kitchen
```

```yaml
type: custom:roomencore-queue
pill: downstairs
```

- The pick is stored in the browser (`localStorage`, `roomencore.pill.<name>`): it survives reloads and is not shared between devices, and automations can't set it. Pill cards with the same name share one pick.
- A picked speaker that no longer exists is ignored: the pill's start applies.
- With no pill card of that name on the view and nothing picked before, a linked card uses its own `entity` or `speaker`.
- After a link change on a linked volume card the pill stays on its speaker; if that speaker was removed, it moves to the edited group.
- A remembered pick wins over a changed `entity` or `speaker` on the pill card; pick again or rename the pill.

Setup and troubleshooting: [one button for several cards](guides/dashboard-cards.md#one-button-for-several-cards).

Queue (`roomencore-queue`): the speaker's queue, scrolling inside `height` pixels (default 420).

```yaml
type: custom:roomencore-queue
speaker: Kitchen
height: 420
```

Search (`roomencore-search`): search music and play it on the speaker. The search field, results and an opened album, artist or playlist scroll inside `height` pixels (default 420; anything that isn't a positive number gives the default). The speaker button sits above that height.

```yaml
type: custom:roomencore-search
speaker: Kitchen
height: 420
```

Playlist (`roomencore-playlist`): one playlist, matched by `playlist` against its id or title (case-insensitive). Without `playlist` the card lists your playlists to pick from.

```yaml
type: custom:roomencore-playlist
speaker: Kitchen
playlist: Road trip
```

## Media lists for dashboards

One call returns favourites, playlists, recent plays and suggestions, each item ready to play and (through Home Assistant) with a cover image an https dashboard can load. Three ways to use it: the server route `GET /api/v1/media`, the response action `roomencore.get_media`, and the card `custom:roomencore-media`. Needs server 0.10.0 or newer (the integration's `MIN_SERVER` is 0.10.0).

### `GET /api/v1/media`

| Query | Type | Default | Meaning |
|---|---|---|---|
| `sections` | comma list | `favorites,playlists,recent` | Any of `favorites`, `playlists`, `recent`, `suggestions`. Order is kept, duplicates and blanks are dropped. |
| `limit` | integer 1-50 | `12` | Items per section. |
| `speaker_id` | string | none | Narrows `recent` and `suggestions` to that speaker, like `/history/recent`. An unknown speaker gives empty lists. `favorites` and `playlists` ignore it. |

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
| `playable`, `browsable`, `editable`, `duration_s`, `provider`, `entry_id` | various | `recent` and `suggestions` | Music-service item fields. `entry_id` only when set. The history extras `played_at`, `speakers` and `score` are removed. |

Errors:

| Case | Result |
|---|---|
| Unknown section name (`sections=foo`) | 422 `{"detail": "unknown section: foo"}` style validation error. |
| `limit` below 1 or above 50, or not a number | 422. |
| Missing or wrong token | 401 `{"error": "unauthorized"}`. |
| Server older than 0.10.0 | 404 (no such route). The integration refuses to set up against such a server and raises a repair issue. |

### Playing an item

Pick the route from what the item has. `{g}` is a group id from `/state` (a speaker's `group_id`), URL-encoded.

1. The item has a `ref`: `POST /api/v1/groups/{g}/queue/items` with `{"ref": "spotify:album:abc", "mode": "play_now"}`.
2. Otherwise it has a `uri`: `POST /api/v1/groups/{g}/queue` with `{"uri": "...", "metadata": "<DIDL-Lite/>", "mode": "play_now"}`.

`mode` is `play_now`, `next`, `end` or `replace`. Both return 202 `{"accepted": true}` and run in the background; a failure arrives as an `error` WebSocket event. An item with `"queueable": false` (a radio station) works only with `play_now`. An item with neither `ref` nor `uri` cannot be played (`raw_ref` does not count).

### `roomencore.get_media`

Response action. Call with `return_response`.

| Field | Required | Meaning |
|---|---|---|
| `entity_id` | no | One `media_player.roomencore_*`. Tailors `recent` and `suggestions` to that speaker (sent as `speaker_id`). |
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

### Card `custom:roomencore-party`

The running party's QR code, join link and speaker, with pending requests (Approve calls `POST /party/requests/{id}/approve`, Reject `.../reject`). With no party, **Start party** calls `GET /music/providers` and then `PUT /party` with `{"group_id": <the group named on the card's selector button>, "service": <first provider with status other than not_connected and capability search>}`. It calls `GET /party` on load, on `party_changed`, and every 5 seconds while the socket is open. Options: `title` (default `Party`), `entry_id` and `show_selector` (without the button, a party starts on the playing group, else the first). With `pill`, it starts on the pill's group. Starting a party is admin-only under the [route policy](#route-policy): the card hides **Start party** when `hass.user.is_admin` is false, and if HA still refuses the call it shows "Only Home Assistant admins can start a party." Guide: [party card](guides/dashboard-cards.md#party-card).

```yaml
type: custom:roomencore-party
title: Party
```

### Card `custom:roomencore-media`

A grid of cover tiles per section. Tap a tile to play it now in the card's speaker, by `ref` when it has one, otherwise by `uri`. Stations stay in the grid. It loads when the card appears, again when it is reconnected to the page, and again when the integration's link to the server comes back, with no polling. Missing covers show an icon; an empty section shows "Nothing here yet" and a failed one "Couldn't load".

| Option | Default | Meaning |
|---|---|---|
| `entity` | none | A RoomEncore `media_player.` entity; its speaker plays the tap and narrows `recent` and `suggestions`. The code also accepts `speaker` (a speaker name) like the other small cards, see the table above. |
| `speaker` | none | Speaker name, used when `entity` is not set. |
| `entry_id` | none | Integration entry, if you have more than one. |
| `show_selector` | `true` | `false` hides the speaker button. |
| `pill` | none | Follow the [pill card](#speaker-button-card) with this name. |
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
