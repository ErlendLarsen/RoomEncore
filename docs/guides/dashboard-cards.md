# Dashboard cards

With the Home Assistant integration you get RoomEncore on a dashboard: the whole app as one card, small cards for one speaker, and a grid of covers to tap. The server's URL and token never reach the browser; the cards talk through the integration.

## Before you start

1. Run the server ([install](install.md)).
2. Install the integration through HACS: HACS, menu, Custom repositories, add `https://github.com/ErlendLarsen/RoomEncore` as type **Integration**, download **RoomEncore** and restart Home Assistant.
3. Add the server. With the add-on, confirm the discovered server under Settings, Devices & services. Otherwise add the RoomEncore integration and enter the server URL and token.

The integration loads the card file itself, so there is no dashboard resource to add. It runs next to the core Sonos integration; RoomEncore's entities are `media_player.roomencore_<speaker>`.

## The full panel

`custom:roomencore-panel` is the web app running inside Home Assistant.

1. Edit a dashboard and add a view with the **Panel** view type (one card fills the page).
2. Add a card with YAML:

   ```yaml
   type: custom:roomencore-panel
   ```

3. With more than one RoomEncore server, add `entry_id: <config entry id>`.

The pages leave room for the player bar at the bottom by measuring it, so nothing hides under it and no gap is left. The panel switches to the wide layout when the card is 700px or wider, whatever the screen size. On a narrow, short card it uses the compact sizing; it never uses the web app's two-column split ([Web app layouts](web-app.md#layouts)).

The cover on the Music home page and in Now playing shrinks to fit the screen's height, so the title, progress and playback controls (and in Now playing the volume) are always on screen without scrolling. With grouped speakers, Now playing fits only the **Group** slider; scroll down for each speaker's slider. On very short screens the cover stops at 160px (140px in Now playing) and the page scrolls instead. The tab bar floats over the page with no backdrop.

What the panel's Music pages add in the house layout:

- **Suggestions.** The home page shows the music home shelves (recent plays, your mixes) under the speakers. Tapping an item plays it in the group shown at the top.
- **Easier EQ.** The volume panel's EQ has bass, treble and loudness. A **Sub** slider (-15 to 15) shows only when the speaker has a sub, and **Surround TV** and **Surround music** (-15 to 15) only when it has rear surrounds. **Reset** puts all of them back to 0 and loudness on.
- **Playlist overview.** Library → Sonos playlists shows a grid of covers. Tap a cover to open the playlist, or its round play button to play it now.
- **Service picker.** With two or more connected services that can search, Search shows a row of chips: **All services** or one service. The choice is not remembered between visits.

Anyone can browse and play. Only Home Assistant admins can edit scenes and automations. Linking music accounts is done in the web app at `http://<host>:8584`; see [accounts](accounts.md).

## Small cards

Each shows one speaker, chosen by `entity` (a `media_player.roomencore_<speaker>`), else `speaker` (a name), else the group that is playing.

```yaml
type: custom:roomencore-now-playing
entity: media_player.roomencore_kitchen
```

| Card | Shows |
| --- | --- |
| `custom:roomencore-now-playing` | Art, title, transport and volume. Tap for the full sheet, which shows format badges such as "Dolby Atmos" or "Hi-Res" when the speaker reports them. |
| `custom:roomencore-queue` | The speaker's queue (option `height`), with **Clear queue** (asks first; shows only when the queue has items). |
| `custom:roomencore-search` | Search and play. |
| `custom:roomencore-playlist` | One playlist (option `playlist`), or a list of playlists. |

All options, with examples: [small cards](../integration.md#small-cards).

## Media card

`custom:roomencore-media` shows a grid of covers for favourites, playlists, recent plays and suggestions. Tap a tile to play it on the card's speaker.

```yaml
type: custom:roomencore-media
entity: media_player.roomencore_kitchen
sections: [favorites, recent]
```

Options (`sections`, `limit`, `columns`, `title`) and the matching action and API route: [media lists](../integration.md#media-lists-for-dashboards) and [card `custom:roomencore-media`](../integration.md#card-customroomencore-media).

## Party card

`custom:roomencore-party` shows the running [party](party.md): its QR code on a white square (so it scans in dark mode too), the join link, the speaker it plays in, and the songs waiting for approval, oldest first, each with **Approve** and **Reject**. It reloads when the party changes, and every 5 seconds while connected.

With no party it says "No party running" and shows **Start party**, which starts one on the first speaker with the first connected music service that can search, using the server's default limits. To choose the speaker, service or limits, start it from the web app (**Settings › Party mode**) or the API, or turn on `switch.roomencore_party`.

```yaml
type: custom:roomencore-party
title: Party
```

| Option | Default | Meaning |
|---|---|---|
| `title` | `Party` | Heading. Must be text. |
| `entry_id` | none | Integration entry, if you have more than one. |

Starting a party needs a Home Assistant admin: for anyone else the card hides **Start party** and says "A Home Assistant admin can start one." Approving and rejecting work for every user. A failed reload (for example the server is down) shows its reason under the card until the next reload works. A server refusal (for example the service is no longer connected) shows its reason under the card.

## Troubleshooting

- **The card says it is offline, with several servers.** Add `entry_id` to its config.
- **The card type is not found.** Reload the browser page. If it persists the card file is missing; the integration logs "RoomEncore card not found".
- **"Open RoomEncore to do that".** The small cards do not link accounts, edit playlists or group speakers. Use the full panel or the web app.
- **Covers do not load on an https dashboard.** They load through Home Assistant's origin, so they should; check the server is reachable.

Entities, actions and the websocket commands are in the [integration reference](../integration.md).
