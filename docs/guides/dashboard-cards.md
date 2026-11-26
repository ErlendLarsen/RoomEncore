# Dashboard cards

With the Home Assistant integration you get RoomEncore on a dashboard: the whole app as one card, small cards for one room, and a grid of covers to tap. The server's URL and token never reach the browser; the cards talk through the integration.

## Before you start

1. Run the server ([install](install.md)).
2. Install the integration through HACS: HACS, menu, Custom repositories, add `https://github.com/ErlendLarsen/RoomEncore` as type **Integration**, download **RoomEncore** and restart Home Assistant.
3. Add the server. With the add-on, confirm the discovered server under Settings, Devices & services. Otherwise add the RoomEncore integration and enter the server URL and token.

The integration loads the card file itself, so there is no dashboard resource to add. It runs next to the core Sonos integration; RoomEncore's entities are `media_player.roomencore_<room>`.

## The full panel

`custom:roomencore-panel` is the web app running inside Home Assistant.

1. Edit a dashboard and add a view with the **Panel** view type (one card fills the page).
2. Add a card with YAML:

   ```yaml
   type: custom:roomencore-panel
   ```

3. With more than one RoomEncore server, add `entry_id: <config entry id>`.

The pages leave room for the player bar at the bottom by measuring it, so nothing hides under it and no gap is left. The panel switches to the wide layout when the card is 700px or wider, whatever the screen size.

Anyone can browse and play. Only Home Assistant admins can edit scenes and automations. Linking music accounts is done in the web app at `http://<host>:8584`; see [accounts](accounts.md).

## Small cards

Each shows one room, chosen by `entity` (a `media_player.roomencore_<room>`), else `room` (a name), else the group that is playing.

```yaml
type: custom:roomencore-now-playing
entity: media_player.roomencore_kitchen
```

| Card | Shows |
| --- | --- |
| `custom:roomencore-now-playing` | Art, title, transport and volume. Tap for the full sheet. |
| `custom:roomencore-queue` | The room's queue (option `height`). |
| `custom:roomencore-search` | Search and play. |
| `custom:roomencore-playlist` | One playlist (option `playlist`), or a list of playlists. |

All options, with examples: [small cards](../integration.md#small-cards).

## Media card

`custom:roomencore-media` shows a grid of covers for favourites, playlists, recent plays and suggestions. Tap a tile to play it in the card's room.

```yaml
type: custom:roomencore-media
entity: media_player.roomencore_kitchen
sections: [favorites, recent]
```

Options (`sections`, `limit`, `columns`, `title`) and the matching action and API route: [media lists](../integration.md#media-lists-for-dashboards) and [card `custom:roomencore-media`](../integration.md#card-customroomencore-media).

## Troubleshooting

- **The card says it is offline, with several servers.** Add `entry_id` to its config.
- **The card type is not found.** Reload the browser page. If it persists the card file is missing; the integration logs "RoomEncore card not found".
- **"Open RoomEncore to do that".** The small cards do not link accounts, edit playlists or group rooms. Use the full panel or the web app.
- **Covers do not load on an https dashboard.** They load through Home Assistant's origin, so they should; check the server is reachable.

Entities, actions and the websocket commands are in the [integration reference](../integration.md).
