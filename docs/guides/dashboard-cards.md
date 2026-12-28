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

## All cards

| Card | Shows | Speaker selector |
| --- | --- | --- |
| `custom:roomencore-panel` | The whole app. | Its own speaker list. |
| `custom:roomencore-now-playing` | Art, title, transport and volume. Tap for the full sheet, which shows format badges such as "Dolby Atmos" or "Hi-Res" when the speaker reports them. | Yes |
| `custom:roomencore-player` | A room's player: cover, title, "Grouped with …", transport and that speaker's volume. Tap the cover or title for the full sheet. Stays when nothing plays. A station says **Live** and has no skip buttons; in a narrow column the volume takes its own row. | Yes |
| `custom:roomencore-volume` | The panel's **Speakers** box: every speaker's volume, link buttons to group and ungroup, and **All** when grouped. | Yes, picks the group |
| `custom:roomencore-pill` | Only the speaker button, driving every card linked to it. | It is the selector |
| `custom:roomencore-queue` | The speaker's queue (option `height`), with a **Clear queue** button (asks first; shows only when the queue has items). While a station or podcast episode plays it is headed **Your queue** and has **Resume**. Rows can be dragged by their handle to reorder. When songs have played, **Clear played** removes them. | Yes |
| `custom:roomencore-search` | Search and play. Results scroll inside the card (option `height`, default 420). | Yes |
| `custom:roomencore-playlist` | One playlist (option `playlist`), or a list of playlists. | Yes |
| `custom:roomencore-media` | A cover grid; tap to play. | Yes |
| `custom:roomencore-party` | The party's QR code, with songs to approve. | Yes, for where a new party starts |

Cards fit columns from about 250px. In a narrow one the queue hides its start times and then the covers. A playlist or media card that can't load says so and offers **Try again**.

## Small cards

Each starts on one speaker, chosen by `entity` (a `media_player.roomencore_<speaker>`), else `speaker` (a name), else the group that is playing.

The button at the top names the speaker or group the card controls. Tap it to switch to another one. The choice lasts until the dashboard reloads, and the card follows the picked speaker if it is grouped or ungrouped elsewhere. Only the volume card groups and ungroups speakers. Hide the button with `show_selector: false` (any small card).

```yaml
type: custom:roomencore-now-playing
entity: media_player.roomencore_kitchen
show_selector: false
```

## One button for several cards

`custom:roomencore-pill` is a speaker button on its own. Cards linked to it all control the speaker or group you pick there, so a view needs one button instead of one per card.

```text
[ Kitchen v ]            <- pill card
[ room player ]          <- pill: downstairs
[ speaker volumes ]      <- pill: downstairs
[ queue ]                <- pill: downstairs
```

### Set it up

1. Add the pill card and give it a `name`. `entity` or `speaker` sets where it starts; without either it starts on the group that is playing.
2. Add `pill: <the same name>` to each small card that should follow it. The name must match exactly, including capitals.
3. Keep the pill card on the same dashboard view as its cards.

A complete stack you can paste:

```yaml
type: vertical-stack
cards:
  - type: custom:roomencore-pill
    name: downstairs
    entity: media_player.roomencore_kitchen
  - type: custom:roomencore-player
    pill: downstairs
  - type: custom:roomencore-volume
    pill: downstairs
  - type: custom:roomencore-queue
    pill: downstairs
    height: 320
  - type: custom:roomencore-search
    pill: downstairs
```

### How linked cards behave

- They hide their own speaker button, whatever `show_selector` says.
- The pill's speaker replaces the card's own `entity` or `speaker`.
- The pick follows that speaker when it is grouped or ungrouped elsewhere.
- Linking or unlinking speakers on a linked volume card keeps the pill on its speaker. If you remove that speaker, the pill moves to the group you are editing.
- A linked party card starts a new party on the pill's group. A running party stays where it is.
- The full panel (`custom:roomencore-panel`) can't be linked.

### Several pills, and which device remembers what

- Use different names for independent sets, for example `downstairs` and `upstairs`. Pill cards with the same name share one pick, so give them the same start.
- Each browser remembers its own pick, also after a reload: a phone and a wall tablet can control different speakers. Automations can't change it.
- A remembered pick wins over the pill card's `entity` or `speaker`. If you change the start and see no difference, pick the speaker from the button, or rename the pill.
- With several RoomEncore servers, give the pill and its cards the same `entry_id`.

### If it doesn't work

| What you see | Why | Fix |
|---|---|---|
| "name is required" | The pill card has no `name`. | Add one. |
| "pill must be a non-empty string" | `pill` is empty or not text. | Put the pill's name there. |
| A linked card ignores the button | The names differ. | Match them exactly. |
| A linked card shows its own speaker | No pill card with that name has been on screen, and nothing was picked before. | Add the pill card to the view. |

All options: [speaker button card](../integration.md#speaker-button-card) and [small cards](../integration.md#small-cards).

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

With no party it says "No party running" and shows **Start party**, which starts one on the speaker named at the top (change it with that button) with the first connected music service that can search, using the server's default limits. To choose the service or limits, start it from the web app (**Settings › Party mode**) or the API, or turn on `switch.roomencore_party`.

```yaml
type: custom:roomencore-party
title: Party
```

| Option | Default | Meaning |
|---|---|---|
| `title` | `Party` | Heading. Must be text. |
| `entry_id` | none | Integration entry, if you have more than one. |
| `show_selector` | `true` | `false` hides the speaker button; a party then starts on the playing group, else the first. |

Starting a party needs a Home Assistant admin: for anyone else the card hides **Start party** and says "A Home Assistant admin can start one." Approving and rejecting work for every user. A failed reload (for example the server is down) shows its reason under the card until the next reload works. A server refusal (for example the service is no longer connected) shows its reason under the card.

## Troubleshooting

- **The card says it is offline, with several servers.** Add `entry_id` to its config.
- **The card type is not found.** Reload the browser page. If it persists the card file is missing; the integration logs "RoomEncore card not found".
- **"Open RoomEncore to do that".** The small cards do not link accounts or edit playlists, and only the volume card groups speakers. Use the full panel or the web app.
- **Covers do not load on an https dashboard.** They load through Home Assistant's origin, so they should; check the server is reachable.

Entities, actions and the websocket commands are in the [integration reference](../integration.md).
