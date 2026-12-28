# Web app

The RoomEncore web app runs in any browser at the server's address, and the same app runs inside Home Assistant as the `custom:roomencore-panel` card ([Dashboard cards](dashboard-cards.md)).

If the server has a certificate and you open the app over `http`, Home shows **Install the app: open the https address**, which links there. **Dismiss** hides the line on this device; the Home Assistant cards never show it.

The `https` page doesn't share the `http` page's sign-in, so it asks you to **Connect RoomEncore**. Before you tap the link, open **Settings › Add a phone** on the `http` page and note the 6 digits, then type them in **Code** on the `https` page and tap **Connect** (don't scan the QR, see [Adding a phone](#adding-a-phone)).

## Layouts

The app picks its layout from the space it has, its own width and the visible height, never from the device or browser name. Resize a desktop window and it switches live; open or close an dual-screen phone and it follows.

| Layout | When | What you get |
|---|---|---|
| **Wide** | width 1024px or more | A side menu on the right (Search, then Home, Library, Discover, System), two columns, content up to 1440px wide beside the menu, gutters that grow with the window. |
| **Split** | width 600–1023px and height 500px or more (dual-screen phone open, iPad, small windows) | Two columns, with the tab bar (Home, Library, Discover, System) centred at the bottom; Search is the magnifier in the header. |
| **Compact** | width under 360px, or under 600px with a short screen (height less than 1.6 × width), such as the dual-screen phone's closed outer screen | The phone layout with tighter margins, a smaller heading and a smaller tab bar (Home, Library, Discover, System); Search is the magnifier in the header. |
| **Phone** | everything else, including phones turned sideways (height under 500px) | One column, the tab bar (Home, Library, Discover, System) and the mini player at the bottom, on every tab including Home; Search is the magnifier in the header. A "Reconnecting" or "Offline" note with a dot appears next to the speaker name when the connection drops; the dot is amber. |

A landscape screen under 700px tall and at least 600px wide (a dual-screen phone opened sideways) puts the mini player and the tabs in one row, as a phone held sideways does.

### Side tab bar (iPhone Duo)

Added to the Home Screen, the app fills the whole screen, and the Duo keeps a column on one side for the clock, Wi-Fi and camera. In closed portrait, closed landscape and open landscape, the four destinations then stand at the bottom of that column, and the mini player stays under the content. Open portrait (no side column), Safari (which keeps the column to itself), notched phones held sideways, wide windows and House mode keep the usual tab bar.

In Safari on an iPhone, a one-time tip above the tab bar says how to add the app to the Home Screen.

### Two columns (split and wide)

- **Home tab:** the house (now playing, scenes, speakers, picks) on the left. The queue on the right shows only when you turn it on (see below).
- **Discover, System and Search:** the house stays on the left, the page fills the right. **Library** uses the full width, with no house beside it.
- The mini player is a bar under the columns with previous, play, next, speakers, queue and volume. Tap the title to open the full player. The bar is absent while nothing is playing; only then does the Home pane show its own now-playing card. When space is short, the bar drops volume, speakers and previous.
- Each column scrolls on its own.
- On a dual-screen phone opened flat (such as the Surface Duo), each column fills one screen and the player bar sits on the right screen, when the browser reports the two screens. Held sideways (screens stacked), and in pages or sheets that open over the app, the layout still spans the hinge.
- On a wide window (1280px or more) a third column shows your Sonos favourites. Choose Radio (favourite stations, which play straight away and can't be queued) in Settings › Appearance › Side column; if you have no stations it shows Favourites. With no favourites the column is not shown. Saved on this device only.

On split and wide layouts Home hides the queue column by default. The **Queue** button in the header (between Search and Settings; on wide, left of Settings) shows or hides it, and the choice is remembered on this device. Phone and House mode have no toggle.

The queue (the sheet, the queue column and the House mode sheet) has **Clear queue**. It asks "Clear the queue? This can't be undone." before it empties the queue, and it shows only when the queue has items. Drag a row by its handle (the grip at the right end) to reorder the queue; the other rows make room, and the list scrolls when you hold the row near its top or bottom edge. With the keyboard, focus the handle and press the up or down arrow. Played songs leave the queue by themselves, as in Spotify: the queue shows the song that is playing and what comes after it. This happens while the queue plays in order, not with shuffle or repeat on, and can be turned off in Settings › Played songs › **Remove played songs**. With it off, **Clear played** appears beside **Clear queue** once songs have played and removes them at once (no question). Playing a row further down removes the rows above it, like Spotify's history leaving the queue. A row's menu has **Play next**, which puts it right after the current song; there is no "Move to top", because a row moved above the played songs landed among them.

### Search, Discover and System

Search is a button (the magnifier in the header, or the first item of the wide side menu). Results appear once you have typed two letters. Discover and System are destinations in the tab bar or side menu; the sections below describe each.

### In Home Assistant

The panel card keeps its own House design: one column below 700px of card width, its wide layout from 700px (decision 117). It also takes the compact sizing on a narrow, short card. It does not use the two-column split, so an dual-screen phone opened in the HA app shows the House phone layout.

### Examples

- iPhone (390 × 844): phone.
- dual-screen phone closed (466 × 678): compact.
- dual-screen phone open (669 × 951): split.
- iPad 6 portrait (768 × 1024): split; landscape (1024 × 768): wide.
- Laptop (1280 × 800) and desktop (1440 × 900): wide.

## Home

Speaker tiles list the selected group first, then speakers that are playing, then the rest, each by name; they don't move while you drag a slider. With more than three speakers, the group sheet and the scene editor have **Select all**. With only one speaker there are no grouping controls (no **Group speakers**, link buttons or **Speakers and grouping** row).

The group button: each online speaker tile on Home has a **+** (add it to the selected group) or **x** (remove it from the group) at the right of its volume slider. It is hidden on a group of one and while a speaker is offline, and is disabled until the change has gone through (all tiles wait together). After a remove, the app follows the speakers that stay in the group.

While you have no scenes, **New scene** is a row at the bottom of Home, above **Edit Home**. Once you have one, scenes show at the top with **New scene** at the end of the row. See [Scenes](scenes.md).

Home shows a list of sections. Each section is one kind of shelf from one source:

| Section | Sources | Shows |
| --- | --- | --- |
| Recently played | Play history, or any service that reports it (Spotify, Apple Music) | What was played lately |
| Suggestions | Play history, or any service with recommendations | Picks for you. Spotify (linked through Sonos) gives Made for you (Discover Weekly, Release Radar) and the Spotify mixes saved in your playlists |
| Playlists | Any service with a playlist library (Sonos, Spotify, Apple Music) | Up to 20 of your playlists |
| Favourites | Sonos | Up to 20 Sonos favourites |
| Radio | Your Radio list | Up to 50 stations you pinned, from any service |
| A service's name | Any service except Sonos | Up to 50 shows, stations or episodes you pinned from it |

The last two are [pinned lists](../api.md#get-apiv1settingshomepins), shared by the household. They appear once they hold something, after Recently played; if you have changed the layout, they are added at the end. On Home, tap a station to play it or a folder to open it.

### Pin to Home

Only users who can change settings see these; it also works in the Home Assistant card. Use the **…** on a row in Search, the Library or a folder:

| Item | Menu rows |
| --- | --- |
| Station | **Add to Radio** and **Add to \<service\> section** |
| Folder, or an episode or show from an [added service](#added-services) | **Add to \<service\> section** |

An item already in a list offers **Remove from …** instead. Sonos items have no service section. A folder or show page also has an **Add to Home** button (**Remove from Home** once added). Each list holds up to 50 items; adding to a full one says "That list is full (50). Remove something first." If a change can't be saved you see "Couldn't save that. Try again." and the list stays as it was. If you hid the list's section in Settings › Home, the item is saved but the message says "Added, but this list is hidden on Home. Show it in Settings › Home". The `roomencore-search` dashboard card has no **…** menu for folders.

"Play history" is RoomEncore's own record of what was played in the house (Settings › Play history).

### Change it

Open **Settings › Home**, or tap **Edit Home** at the end of Home, which opens Settings scrolled to the Home group (not shown in the Home Assistant card, or to people who can't change settings). Every change saves at once and applies to everyone in the house: other open apps and the HA panel reload Home on their own.

- **Change the source:** each section shows its source under its name; tap it to pick another service (a section with only one possible source has no picker). A service you have not connected is marked "(not connected)". You can still pick it, but the section stays empty until you connect it.
- **Reorder:** use ↑ and ↓.
- **Hide:** ✕ takes the section off Home.
- **Pinned items:** a Radio or service section is named after its list, has no source picker, and lists its items underneath, each with ↑, ↓ and ✕ to remove it. In **Add a section** these appear as **Pinned · \<name\>**.
- **Add:** tap **Add a section** and pick a hidden one.
- **Reset to default:** shown once you have changed anything. It brings back the built-in layout: Play history suggestions and recently played, then each connected service's recently played and suggestions.

Only users who can change settings can edit Home. Everyone else sees the list read-only. If you hide every section, Home shows no shelves at all.

A section stays in your layout when its service is disconnected or removed. It shows nothing until the service is back. Sections that are empty right now are left out of Home.

For scripts, the layout is `GET`/`PUT`/`DELETE /api/v1/settings/home` ([API](../api.md#get-apiv1settingshome)).

## Open or play an album

Tap an album to see its songs. To play it without opening it, tap the play button: on the cover in a shelf (Home, Discover and the Library suggestions), or beside **…** in a list (Search, Library, an artist's releases). The same goes for playlists that can be opened. Songs, stations and Spotify playlists linked through Sonos have no song list, so a tap plays them.

A Sonos favourite that is a Spotify album opens the Spotify album page; its play button plays the favourite. While Spotify isn't connected, a tap plays the favourite instead.

## Library

**Library** opens on **All**, then has a tab for each connected service with a library. The tabs run across the top (they scroll sideways when there are many) with a link button at their right end that opens **Music accounts**. Each tab starts with suggestion shelves, then a row of chips that choose which list to show (they scroll sideways on a phone); tap a song to play it on the chosen speaker or an album to [open it](#open-or-play-an-album), and use **Show more** at the bottom of a long list.

| Tab | Suggestions | Lists |
| --- | --- | --- |
| **All** | The Home shelves from every service, plus what you played recently | Sonos favourites and playlists, as two chips (they hold items from every service) |
| A service, such as **Spotify** | Every shelf that service offers (recently played, made for you, picks), even ones your Home layout hides | That service's lists, one chip each (Playlists, Albums, Liked songs) |

A service whose suggestions fail or time out shows just its lists. The tabs only appear once a service with a library is connected; until then Library shows the Sonos chips and the link button alone.

| Service | Lists | Needs |
| --- | --- | --- |
| Spotify | Playlists, Albums, Liked songs | Spotify linked either way: through Sonos, or your own developer app ([Connect music accounts](accounts.md#spotify)) |
| Apple Music | Playlists, Albums, Artists, Songs, Stations | The Apple Music account |

Spotify through the Sonos link:

- Albums open to show their songs. Playlists play whole: opening one to see its songs needs the developer-app sign-in for now.
- The lists come from the folders Sonos shows for your Spotify library, found by name. If a list says "Nothing here yet." while you know it isn't empty, the folder likely has a name RoomEncore doesn't recognise.
- The same Spotify playlists can also be a Home section (Settings › Home › **Add a section** › Playlists, source Spotify).

Search finds Spotify both ways too; when both are linked, the developer app is used.

### Added services

Any other service in the Sonos catalogue, such as a radio or podcast service, can be added (Spotify and Apple Music have their own set-up). Only admins see the controls below.

1. Open **Music accounts** (the link button in Library) and tap **Add a service**.
2. Find it with **Search services**; the ones Sonos has seen you use come first. The sheet keeps its height while you search and stays above the on-screen keyboard. Tap **Add**.
   The sheet reminds you to add the service in the Sonos app too; until then it plays from its stream address (no queueing, and some items won't play).
3. A service without a sign-in is ready at once. Otherwise its sign-in page opens in a new tab: log in there, come back and tap **Done, I've logged in**.

The service's row in Music accounts has **Remove**, and **Connect** or **Reconnect** when it isn't signed in. Playing or queueing an item from a service whose sign-in has expired says "Sign in to that service again in Music accounts".

In lists, songs and episodes show their length when the service gives it, and a podcast episode shows the start of its summary (two lines) under the title.

Each added service that is signed in gets a Library tab with its own folders, and is included in Search (folders there appear under Playlists). Tap a folder to open it; it has no **…** and no swipe. A station only plays at once: its **…** holds **Play now** alone, with no swipe, **Play next** or **Add to queue**. Added services are not offered to party guests.

### Manage playlists

Controls show only for playlists you can change: Sonos playlists, and playlists of a service that can edit them (Spotify with your own developer app, Apple Music). Others show nothing, or "You can't edit this playlist."

- **New playlist:** in Library, under the Playlists chip (All tab, makes a Sonos playlist) or a service's Playlists chip. The new playlist opens so you can add songs. Spotify linked only through Sonos can't be edited: its Playlists chip says "Spotify linked through Sonos can't be edited here." and has no button.
- **Rename and Delete:** on a playlist row's **…**, or in the playlist's **Edit** mode. Names are trimmed; an empty name is refused.
- **Edit mode:** a name field above the songs, plus the existing reorder and remove. Nothing is sent until **Done**; **Cancel** drops it all. **Delete playlist** asks first.
- **Delete:** Sonos and Apple Music delete the playlist. On Spotify it only unfollows it, and the question says so ("Others who follow it keep it."). If it was the open page, you go back.
- **Spotify:** removing a song removes every copy of it.
- If a change fails you see "Couldn't rename", "Couldn't delete" or "Couldn't create" and nothing changes.

## Discover

Discover shows what Home and Library's All tab do not:

- **Radio:** your Sonos favourites that are stations. Tap one to play it now; a station can't be added to the queue, so it has no "add to queue".
- **One shelf per linked music service** that offers stations, such as "Apple Music stations".
- **Discover shelves** from each linked service that has them. Spotify (linked through Sonos) shows Made for you, Your mixes, Popular playlists, Charts, New releases and Genres and moods. Tap a genre or mood to open its playlists. If Spotify needs relinking, its shelves are left out and the rest still shows.
- **Music services:** opens the Music accounts sheet, where you link Spotify and Apple Music. [Added services](#added-services) are added there too; **Other services on Sonos** holds the Sonos-linked ones.

A section with nothing to show is hidden. With no stations and no service linked you see "Nothing to discover yet. Link a music service to see what's on it here." and a Music services button. If Discover can't load at all it says "Couldn't load Discover." with a Retry button. Suggestions stay on Home and in Library's All tab.

## System

System lists the places you change the setup, in five groups. Each row opens a sheet over the page.

| Group | Row | Opens |
|---|---|---|
| Speakers | Speakers and grouping (shows "2 speakers", "Loading speakers…", or "No speakers found yet.") | Group sheet |
| Music | Accounts | Linked music accounts |
| Automation | Automations | Automation list |
| Automation | Party mode | Party sheet |
| Phones | Add a phone | Pairing code and QR (not shown in the Home Assistant card) |
| App | HTTPS (shows "Off", "On" or "Problem"; no value if the server is too old to say) | [HTTPS page](#https) (not shown in the Home Assistant card) |
| App | Settings | Settings sheet |

### HTTPS

The page says whether HTTPS works and what to do if not.

- **Off:** no certificate is set. It lists what is needed (a name, a certificate, the two settings) and links to the [HTTPS guide](https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md).
- **On:** shows the address as a link and the date the certificate is valid until. A reverse proxy that handles HTTPS also shows as On.
- **Problem:** each thing to fix is one sentence: a file that is missing or cannot be loaded, an expired certificate, a public address the certificate does not cover, no address to open, or a name that points somewhere else. A name only the server cannot look up, or a certificate expiring soon, is shown as a note and the row stays On. If HTTPS is down, restart the server after fixing the files.
- A certificate that expires within 21 days is mentioned on the page, but the row still says On.

**Test from this device** opens the address's health check from your browser. If that fails, the likely causes are a certificate the device does not trust, a router that blocks names pointing to local addresses (DNS rebinding protection), or a name the device does not know. **Check again** reads the status anew. The fields behind the page are in the [API reference](../api.md#get-apiv1settingshttps).

## Sheets

Speakers, Settings, the player's menus and the other panels that slide up keep their title row in place: only what is under it scrolls, even on a short screen. The way out is always there: **Close** (or **Done**), or **Cancel** where the sheet asks for something (menus, a playlist name, adding to a playlist). Tapping outside and Escape also close. While a list is being fetched the sheet says so, and if it can't be loaded it says that and offers **Try again**.

A short message about something you did appears above the tab bar and goes away by itself; longer messages stay longer.

## Settings

Open Settings from **System › Settings** or the gear in the header. It is a sheet that scrolls; the title and **Close** stay at the top. Each group is a rounded panel of rows, in this order:

| Group | Rows |
|---|---|
| Appearance | **Background**: Artwork or Plain ([details](#background)). Hidden in the Home Assistant panel. |
| Home | The section editor ([above](#change-it)). |
| Location | **Coordinates** ("Not set" until a location exists), **Source** (From Home Assistant, From this device, Set by hand), **Timezone** (a picker), **Use this device's location**. Sunrise and sunset automations use it. |
| Country | **Country**: **Automatic** (the server's own: `ROOMENCORE_COUNTRY`, else Home Assistant's country, else `us`) or a country name. It picks the Apple Music catalogue used while signed out (albums, artist pages, links, radio) and by Home Assistant's search action, and applies at once. The app's own search needs a signed-in account, which uses its own country. |
| Dates | **Date format** for episode publish dates ([details](#date-format)). |
| Play history | **Remember what's played** (a switch; off stops recording and hides the history shelves on Home) and **Clear play history** (asks first). |
| Queue | **Swipe right** and **Swipe left**: Play next or Remove from queue. Saved on this device. |
| Party | **Party mode** opens the party sheet. |
| Phones | **Add a phone**. Not shown in the Home Assistant card. |
| Automations | **Automations** opens the list. |
| About | **Version** (the server's, left out if it can't be read) and **Licence** (Apache-2.0). |

Texts you may see under Location: "Not set. Sunrise and sunset automations need a location." (no location yet), "This browser can't share its location.", "Location permission was denied.", "Couldn't change the timezone." Under Country: "Couldn't change the country." Under Play history: "Couldn't change play history." or "Couldn't clear play history." People who can't change settings see the pickers and switches disabled.

## Player

**Radio** shows the station's logo and name, with the song and artist under it when the stream sends them. A **podcast episode** shows the episode title, the show and its picture. Neither has covers beside it, and a swipe on the picture does nothing; with music, the previous and next covers sit beside it and a swipe skips.

The seek or progress bar and the elapsed and remaining times show only for a track with a length. A station shows a small **Live** label in their place; the TV input shows neither. Previous, next, shuffle and repeat are hidden for a station, an added service's podcast episode and TV, because nothing is queued behind them. On a short landscape screen (under 700px tall and 540 to 1100px wide, such as a phone held sideways or a foldable) the full player puts the cover on the left and the title and controls on the right.

Playing a station or an added service's podcast episode leaves your queue alone. While it plays there are no previous, next, shuffle or repeat buttons, an episode has a progress bar you can drag, and "Up next" and the queue are called **Your queue**, with **Resume** and **Show all (N)**, which opens the whole queue (back to the track it was on, which it follows if you remove or move rows before it, and which survives a server restart; or the last one if the queue got shorter) and **Clear** (asks first). Both are hidden when the queue is empty. **Play next** and **Add to queue** still put an episode in the queue. An episode shows its publish date, when the service gives one, in lists (before the length) and in the player.

The player's **Queue** button opens the queue; closing it returns to the player. On the TV input the player, mini player and House stage show a TV icon, the title "TV" and the input format (for example "Dolby Atmos (DD+)") as the artist.

Tap the **…** button in the player's header (next to Queue) to open a menu. It shows whenever a group is selected, and each row closes the menu when you pick it.

| Row | Shows | Does |
|---|---|---|
| Crossfade | On or Off | Toggles crossfade for the group ([API](../api.md#post-apiv1groupsgroup_idcrossfade)). |
| Sleep timer | Off, or "23 min left" | Opens the picker (Off, 15, 30, 45, 60, 90 min) ([API](../api.md#post-apiv1groupsgroup_idsleep-timer)). |
| EQ | | Opens the EQ sheet: bass, treble and loudness per speaker, plus sub and surround levels where a speaker has them, and a **Reset** button for each ([API](../api.md#post-apiv1speakersspeaker_ideq)). Only shown when a speaker in the group supports EQ. |
| Add to playlist | | Adds the current track to a playlist. Only shown for music playing from the queue, not for radio or TV. |
| View album | | Opens the song's album. Spotify and Apple Music songs only, see [View album and View artist](#view-album-and-view-artist). |
| View artist | | Opens the song's [artist page](#artist-page). Spotify and Apple Music songs only. |
| Start Radio | | Plays the song and similar ones, see [Start Radio](#start-radio). Spotify and Apple Music songs only. |

If the track changes while the menu is open, its heading, View album, View artist and Start Radio stay with the song you opened it on.

Rows that do not apply are not shown, rather than greyed out. The rows show the live state: if someone else toggles crossfade while the menu is open, the row follows. EQ used to sit under each speaker's volume slider; it now lives only here.

## View album and View artist

A Spotify or Apple Music song's menu offers **View album** and **View artist**: the player's **…**, a queue row's **…**, and the **…** on a song in Search, the Library, an album, a playlist or a Sonos favourite. The page opens on top of what you were doing (the player or queue closes), and Back returns to the page underneath.

Needed:

- For Spotify songs: Spotify linked in the Sonos app and shown as connected. The developer app alone is not enough.
- For Apple Music songs: nothing, no sign-in needed. Without sign-in you can open the album and artist pages and play from them, but not save or add to a playlist. Songs that exist only in your library get no rows. [Accounts](accounts.md#apple-music) has what playing needs.
- Radio, TV and other services never get the rows.

The web app and the full Home Assistant panel have them; the dashboard cards do not.

| Message | Why |
|---|---|
| "Spotify doesn't name that for this song" (or "Apple Music …") | The service gave no album, or no artist, for this song. |
| "Couldn't load this. Try again." | The lookup failed ([API](../api.md#get-apiv1musicitemsreflinks)). |
| The Music accounts sheet opens | The Spotify link or the Apple Music sign-in has expired or is gone; renew it. |

## Start Radio

**Start Radio** is in the same menus as View album and View artist, with the same needs.

For an Apple Music song it plays Apple's station for the song at once. The station is endless and has no visible queue; it replaces what is playing, and your queue is left as it is. Apple Music must be linked in the Sonos app; if it is and you still get "There's no radio for this song", save one Apple Music song as a Sonos favourite.

For a Spotify song it fills the speaker's queue with the song and about 49 similar ones ([API](../api.md#post-apiv1groupsgroup_idradio)), and turns shuffle off (and repeat one, if it was on). A second tap while the first is still being looked up does nothing, for either service.

- If that song is playing (or paused) from the queue, it carries on and the radio replaces the songs after it.
- Otherwise the queue is replaced: the song starts at once and the radio is added after it.

The player or queue you started it from stays open.

| Message | Why |
|---|---|
| "Starting radio" | The radio was found; the speaker is filling its queue. |
| "Choose a speaker first" | No speaker is selected. |
| "There's no radio for this song" | The service has none for it, or (Apple Music) it isn't linked in the Sonos app. Nothing was changed. |
| "Couldn't start the radio. Try again." | The lookup failed. Nothing was changed. |
| The Music accounts sheet opens | The Spotify link (or the Apple Music sign-in) has expired or is gone; renew it. |

## Search

The search button opens Search as a full page. The chips **All**, **Radio**, **Shows** (folders), **Songs**, **Albums** and **Playlists** choose what to look for. **All** shows up to 5 of each kind per service; a chip shows all it got back, and a service's list grows by itself as you scroll toward its end when it has another page (Spotify's developer app gives 10 at a time). This holds for every service and every chip. Library lists, such as Spotify playlists, albums and songs, load the same way, and so do the songs of a playlist, show or folder you open (an album loads whole; tapping **Edit** on a playlist first loads all of it) and the party guest's song search. If a page doesn't load, the list stays and **Try again** appears under it. Where the browser can't watch scrolling, a **Show more** button does it. Back returns to the page you were on, and the words you typed are still there if you open Search again. Open an album or playlist from a result and it appears over Search; Back from there returns to the results. Choosing a tab or a speaker closes Search.

### Artist page

Opening a Spotify artist shows its picture and name, top songs, then its releases: **Singles** and **Albums**, or one list called **Albums and singles** when Spotify's developer app isn't connected ([API](../api.md)). Tap a song to play it, or a release to open it; Back steps through the pages you opened, one at a time. If the Spotify link has expired or is gone, the Music accounts sheet opens (the dashboard card says "Open RoomEncore to do that"); relink, then **Try again**. The `roomencore-search` dashboard card does the same. This needs Spotify linked through Sonos; without that link, and for other services except Apple Music, an artist opens as a plain list.

An Apple Music artist shows its picture and name, up to 10 top songs, then **Singles** and **Albums** (up to 100 of each), signed in or not. An artist that exists only in your library opens as a plain list.
## Background

Open **Settings** (the gear) › **Appearance** › **Background** to choose what sits behind the app.

| Value | Look |
|---|---|
| `Artwork` (default) | The current track's art, blurred, tints the page. |
| `Plain` | No blurred art; just a soft glow in the cover's colour. Lighter on older devices. |

The choice is saved on this device only: each phone, tablet or browser keeps its own. It is not shown in the Home Assistant panel, which always uses Plain.

It is stored in the browser's `localStorage` under `roomencore.appearance`, as JSON. To reset it by hand, delete that key.

```json
{"background": "artwork", "side": "favourites"}
```

`background` is `"artwork"` or `"plain"`; anything else counts as `"artwork"`. `side` is `"favourites"` or `"radio"`; anything else counts as `"favourites"`. Each key is checked on its own, so changing one never resets the other.

## Date format

**Settings** › **Dates** › **Date format** sets how episode publish dates are written.

| Value | 2 January 2026 reads |
|---|---|
| `DD/MM/YY` (default) | 02/01/26 |
| `DD/MM/YYYY` | 02/01/2026 |
| `MM/DD/YY` | 01/02/26 |
| `YYYY-MM-DD` | 2026-01-02 |

The choice is saved on this device only (`dates` under `roomencore.appearance`: `dmy`, `dmy4`, `mdy` or `iso`). Dashboard cards on the same device and Home Assistant address use it too. Folders and stations show no date, and a placeholder date from a service (before 1900) is left out.

## Party

Open **Settings › Party mode** to let guests add songs from their phones by scanning a QR code. Guests land on a page of their own at `/party`, with no app, account or household token. Guests search one connected service; [added services](#added-services) can't be picked. See the [party guide](party.md).

## Adding a phone

Connect another phone without copying the API token. On a device that is already connected:

1. Open **Settings › Add a phone**. RoomEncore shows a 6-digit code, its QR code and how long it still works.
2. On the new phone, scan the QR code with the camera. The link opens RoomEncore and connects; the code is removed from the address.
3. Or open `http://<host>:8584` on the phone and type the 6 digits in **Code** on the Connect screen.

| Rule | Value |
| --- | --- |
| Valid for | 5 minutes, one phone |
| Codes at once | 5; making a sixth cancels the oldest |
| Wrong tries | 5 a minute per device, then "Too many tries" for a minute. 20 wrong tries in all cancel every open code |
| Access | The phone gets the household token: full access, like the device that made the code |

The QR link starts with the address from **Settings › Address for QR codes** when one is set, otherwise with the address the app is open on. A phone can't open `localhost`, so the server replaces that with its own network address. If phones need a different one (for example an `https` name), set it there.

Messages on the Connect screen:

| Message | Meaning |
| --- | --- |
| That code is wrong or has expired. | The digits are wrong, the code was used, or 5 minutes passed. Press **New code** on the other device. |
| Too many tries. | Wait a minute. |
| Can't reach the RoomEncore server. | The phone isn't on the server's network, or the server is down. |

Pasting the token still works under the code field. **Add a phone** isn't shown in the Home Assistant card, which connects through Home Assistant. The API behind it is in [Pairing](../api.md#pairing).
