# Changelog

## 0.29.1

Update the app first, then the integration, restart Home Assistant and reload the browser.

**Changed:**

- Speaker lists put the selected group and playing speakers first, and number rooms in order (2 before 10).
- With many speakers, the **All** volume sits on top, long lists scroll on their own, and grouping and scenes have **Select all**.
- With one speaker, grouping controls are hidden.

**Fixed:**

- The player, side tabs and header could end up shifted on an iPhone after moving between tabs.
- Artist and other pages could show the page underneath.
- Swiping or skipping could leave the cover blank while the next one loaded.
- A speaker reporting queue changes many times a second no longer makes apps reload the queue nonstop.
- Apple Music artwork is sharper.

## 0.29.0

Update the app first, then the integration, restart Home Assistant and reload the browser.

**Added:**

- On an iPhone Duo, added to the Home Screen, the tabs stand in the side column beside the clock and camera.
- Lists and sheets say when they are loading or empty, and offer **Try again** when something fails. Search says to type at least two letters.

**Changed:**

- Radio stations show **Live** instead of a time bar, and the TV input shows neither. Skip, shuffle and repeat are hidden when there is nothing to skip to.
- Short landscape screens show the cover beside the controls.
- Sheets keep their title and Close button in view, and Home sections are edited in a more compact list.
- Text is easier to read over very light and very dark covers.
- Dashboard cards fit narrow columns.

**Fixed:**

- Adding to or removing from a Home list works in the dashboard cards and panel, and no longer loses another device's change.
- With shuffle on, **Play now** starts the song you picked.
- After a restart, RoomEncore remembers which item a direct stream is.
- A message says when an added item's Home section is hidden, or when a service needs signing in again.
- Afghanistan, Palau and Nauru are removed from the country list.

## 0.28.0

Reload the browser. No integration update needed.

**Added:**

- On an iPhone Duo (or any dual-screen device) spread across both screens, Home sits on the left, the queue opens on the right, and sheets and the player use the right screen. Nothing crosses the hinge.
- Every list that shows a limited number of items loads the next page as you scroll: all services, every chip, folders and guest search.

**Changed:**

- Sheets open as a centred dialog on iPad and desktop, and a closed sheet no longer leaves a sliver along the bottom edge.
- The tab bar and header have a soft blurred edge, the background is one colour on every page, and Search and album pages share it.
- Checkboxes are round ticks, settings toggles are on/off switches, and Party, Accounts and Home editor use grouped rows.
- Buttons, links and volume bars are at least 44px to tap, and sideways on a phone the player and tabs fit without cutting.

## 0.27.0

Update the integration too, then reload the browser.

**Added:**

- Search and Library lists load the next page by themselves as you scroll toward the end, without the page jumping.
- Drag a queue row by its handle to reorder it; the arrow keys work on the handle too.
- Played songs leave the queue by themselves, so it starts at the current song (not with shuffle or repeat on). Settings › Played songs turns it off; **Clear played** removes them by hand.
- **Show all** in Your queue on Home opens the whole queue.

**Changed:**

- **Move to top** is gone from a queue row's menu; **Play next** puts a song right after the current one.

## 0.26.1

Update the integration too, then reload the browser.

**Added:**

- **Show more** under a service's search results when one kind is chosen (Spotify gives 10 at a time).
- The Add a service sheet says to add the service in the Sonos app too.

**Fixed:**

- Resume after a station or podcast episode survives a restart and follows its track when earlier queue rows are removed or moved.
- The app's log says why a Home shelf, service or album art request failed, and no longer reports a client leaving mid-send as an error.

## 0.26.0

Update the integration too, then reload the browser.

**Changed:**

- Simpler Spotify setup: **Connect Spotify** is one login, and your own developer app is an optional extra for playlist editing and saving.
- The Spotify login through Sonos finishes by itself; there is no **Done** button.

**Fixed:**

- Discover Weekly and your mixes can be added back when only the developer app is connected (Music accounts › Spotify › **Add Discover Weekly**).

## 0.25.2

Update the integration too.

**Changed:**

- When Spotify refuses a request, the app's log now says why.
## 0.25.1

Update the integration too, then reload the browser.

**Added:**

- Choose how publish dates are written in Settings › Dates. The default is DD/MM/YY.

**Fixed:**

- Spotify search through your own developer app asks for no more results than Spotify allows.
- **Your queue** is laid out properly, with square covers and artist names.
- Folders and stations no longer show a date such as 1/1/01.

## 0.25.0

Update the integration too, then reload the browser.

**Added:**

- Radio and podcasts show their logo, show name and details in the player.
- Publish date, length and description in episode lists.
- **Your queue**: while radio or a podcast plays, resume or clear your music queue.
- Services you have not added in the Sonos app can often still play, though not be queued.

**Changed:**

- Playing a podcast episode no longer adds it to your music queue.

**Fixed:**

- Add a Service keeps its size while you search, so results stay above the keyboard.

## 0.24.0

Update the integration too, then reload the browser.

**Added:**

- **Other music services**: services added in the Sonos app, such as NRK Radio or TuneIn, can be added to RoomEncore to browse, search and play.
- **Radio on Home**: add stations from any service to your own list, and put them in your order under Edit Home.
- A Home section per service for the shows, stations and episodes you choose.
- **Radio** and **Shows** filters in Search.

**Changed:**

- Search results from added services show stations first, with close title matches on top.

## 0.23.1

Update the integration too, then reload the browser.

**Fixed:**

- The HTTPS page no longer says Problem when only the server cannot look up your name, which happens when a router hides names that point to private addresses. It is now a note.

## 0.23.0

Update the integration too, then reload the browser.

**Added:**

- **System › HTTPS** shows whether HTTPS works, what is wrong and how to fix it, with a test from your device.
- **Settings › Country**: pick your country from a list.
- A [guide to HTTPS and first-time setup](https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md), and plain-language help on the Configuration tab.

**Changed:**

- The `country` option is gone from the Configuration tab. If you had set it, pick it again under Settings, or Home Assistant's country applies.
- A renewed certificate is picked up without a restart.

**Fixed:**

- A bad certificate no longer stops the server; it serves plain HTTP and says why.

## 0.22.0

Update the integration too, then reload the browser.

**Changed:**

- With a certificate set, port 8584 now answers both `http://` and `https://`. Over `http://`, Home shows a link to the `https://` address for installing the app.
- The `https://` address is a separate site to the browser, so pair again there (Settings, add a phone).
- **`http://` is not encrypted.** Use `https://` outside your home network and don't expose the port to the internet.

**Fixed:**

- When saving the public address fails, you see the reason.

## 0.21.3

Update the integration too, then reload the browser.

**Changed:**

- **Use your own developer app** is a pill button, and its description now sits under it like the Sonos link's, so you see both options at once.
- **Music services** on Discover opens Music accounts, the same sheet as in the Library.

**Fixed:**

- A Sonos link left unfinished no longer shows **Done – I've logged in** forever on a service you linked another way. It expires after 15 minutes.

## 0.21.2

Update the integration too, then reload the browser.

**Changed:**

- **Use your own developer app** is a button with a short description of what it adds, a link to the Spotify dashboard and a new step-by-step guide.

## 0.21.1

Update the integration too, then reload the browser.

**New:**

- **One-tap Spotify sign-in** with your own developer app: add the redirect address the sheet shows, then sign in and approve. **Trouble signing in? Use paste instead** is still there.

## 0.21.0

Update the integration too, then reload the browser.

**New:**

- **Spotify with your own developer app**: the accounts sheet offers the Sonos link or your own Spotify developer app, with a setup guide. Sign-in works by pasting the address Spotify sends you back to.

**Fixed:**

- Compilation albums collapse into one entry in play history.
- **Clear play history** no longer leaves a stray row from a track that was already playing.
- Turning off **Remember what's played** hides the history shelves on Home.

## 0.20.0

Update the integration too, then reload the browser.

**New:**

- **Manage playlists** in the web app: **New playlist** in the Library, **Rename** and **Delete** on a playlist's **…** menu, and a name field and **Delete playlist** in a playlist's Edit mode. Spotify linked only through Sonos stays read-only. On Spotify, delete only unfollows.

## 0.19.0

Update the integration too, then reload the browser.

**New:**

- **View album**, **View artist** and **Start Radio** for Apple Music songs, without signing in to Apple Music in RoomEncore. Apple radio plays Apple's own station and leaves your queue as it is.

**Fixed:**

- "Add to playlist" offers Sonos playlists for services RoomEncore can't edit, instead of failing.
- Party requests are refused once the party's music service is disconnected.

## 0.18.0

Update the integration too, then reload the browser.

**New:**

- **Start Radio** in the song, queue and player menus: fills the queue with the song and similar ones. On the song that is playing, only the upcoming songs are replaced.
- Albums open on tap from Home, Discover, Library and Search, with a play button for one-tap play.

**Fixed:**

- Opening something from an already opened page works every time.

## 0.17.0

Update the integration too, then reload the browser.

**New:**

- **View album** and **View artist** in the "…" menu on Spotify songs and in the player. Needs Spotify linked through Sonos.
- An artist page with image, top songs, singles and albums. Singles and albums are split when your own Spotify developer app is connected.

**Fixed:**

- Albums with more than 50 tracks show all of them.

## 0.16.1

Update the integration too, then reload the browser.

**Fixed:**

- The media card loads again after the connection to the server drops and comes back.
- The accounts sheet explains how to switch Spotify to your own developer app, and which address to paste when signing in.
- The server still starts if play history can't be recorded.

## 0.16.0

Update the integration in HACS too, then reload the browser.

**New:**

- Set the address for QR codes in Settings.
- Home shows Spotify suggestions (Made for you, Your mixes). With a customised Home, add them in Settings › Home.

**Fixed:**

- Party and pairing QR codes no longer point at localhost in Home Assistant.
- Saving the public address works in the Home Assistant panel.
- The Spotify library lists your own playlists, albums and liked songs, not Spotify's Popular Playlists.

## 0.15.0

The cards come with the integration: update it in HACS too, then reload the browser.

**New:**

- A room player card (`custom:roomencore-player`) with transport and the room's volume.
- A speaker volume card (`custom:roomencore-volume`) with grouping buttons.
- A speaker button card (`custom:roomencore-pill`) that drives every card with `pill: <name>`.
- Every small dashboard card has a button to switch which speaker or group it controls (hide it with `show_selector: false`).
- **Clear queue** is a rounded button.
- The search card has a fixed height (`height`, default 420) and scrolls its results.

## 0.14.2

**Fixed:**

- Now playing with grouped speakers: the cover is sized around the Group slider only; scroll down for each speaker's slider.

## 0.14.1

**Fixed (Home Assistant Music page):**

- The cover on Home and in Now playing shrinks to fit the screen, so the playback controls are always visible without scrolling.
- With scenes saved, the Speakers and Up next panels no longer run past the screen edge or under the tab rail.
- The dark bar behind the bottom tab bar is gone.

## 0.14.0

**New:**

- Home: a link/unlink button on each speaker tile groups or ungroups it in one tap.
- Discover: Spotify shelves (Made for you, Your mixes, Popular playlists, Charts, New releases, Genres and moods) from the Sonos-linked Spotify.

**Breaking: rooms renamed to speakers.** Change these before updating:

- API: every `/rooms` route is now `/speakers` (for example `POST /api/v1/speakers/{speaker_id}/volume`).
- Fields: `room_id` is `speaker_id`, `room_ids` is `speaker_ids`, `rooms` is `speakers` and `coordinator_room_id` is `coordinator_speaker_id`, in state, scenes, automations, play history and WebSocket events.
- Automation condition type `room_playing` is now `speaker_playing`. Stored automations are migrated automatically.
- Guest page: the `/party` response key `room` is now `speaker`.
- Home Assistant cards: the YAML option `room:` is now `speaker:`. Edit your dashboards.
- The Home Assistant integration needs server 0.14.0 or newer. Entity ids are unchanged.
- Update the add-on and the Home Assistant integration together: a 0.13 integration can't talk to a 0.14 server.
- The upgrade migrates stored data one way; take a backup first if you may roll back.
