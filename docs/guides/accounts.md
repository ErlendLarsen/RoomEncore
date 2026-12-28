# Connect music accounts

You will be able to search and play from your music services in RoomEncore. Speakers always play straight from the service; RoomEncore never streams audio. Search also works with no account, over the Apple Music catalogue.

Open **Library**, then **Music services** (or **Discover**, then **Music services**), to link a service. The **Music accounts** sheet lists Apple Music, Spotify and Sonos. Sonos favourites and playlists need no account.

## Spotify

Start with **Connect Spotify**: one login through Sonos. The developer app is an optional extra on top, for what the Sonos login can't do. Spotify keeps Discover Weekly and its mixes away from developer apps, so the two can't be merged.

| Login | Gives you |
|---|---|
| **Connect Spotify** (through Sonos) | Search; playlists, albums and liked songs that play whole; Discover Weekly and your mixes; artist pages and song radio |
| **Add playlist editing and saving** (your own developer app) | Open and edit your playlists, save songs, recently played |

### Sonos login

1. In the Music accounts sheet, tap **Connect Spotify**.
2. Log in on the Sonos page that opens.
3. Go back to RoomEncore. The sheet finishes the link by itself within a few seconds; keep it open. **Cancel** stops waiting.

If you connected your developer app first, Spotify shows **Add Discover Weekly** until the Sonos link is in place. A reinstalled app (or moving from a local add-on to the store one) has its own data, so log in again there.

If it says "Not linked. Try again." (after 15 minutes), start over. The token is stored in `<data dir>/music-tokens.json` (file mode 600) and is never logged.

### Own developer app

A step-by-step version with the Spotify dashboard is in [Spotify with your own developer app](spotify-developer-app.md).

1. Create an app at `developer.spotify.com/dashboard`.
2. In its settings add the redirect address the sheet shows, and copy the app's **Client ID**. Relay sign-in needs `https://erlendlarsen.github.io/RoomEncore/spotify-callback/`; paste sign-in needs `http://127.0.0.1:8585/callback`.
3. In the sheet tap **Add playlist editing and saving** (its description sits under the button), paste the Client ID and tap **Continue**.

**Relay sign-in** (one tap). Sign in and approve in the tab that opens. It passes through a small static page, then returns to RoomEncore, which finishes the link. It is not offered when RoomEncore is served behind a path prefix (for example Home Assistant ingress); that uses paste.

**Paste sign-in** (fallback, also under **Trouble signing in? Use paste instead**). After you approve, the browser shows a page that won't load, at an address starting with `127.0.0.1`; that is expected. Copy the whole address from the address bar into **Paste the address you landed on** and tap **Finish**.

## Apple Music

Today you paste a Music User Token.

1. Sign in to music.apple.com in a desktop browser.
2. Open the browser's developer tools, go to the cookies for music.apple.com and copy the value of `media-user-token`.
3. In RoomEncore, paste it into **Paste Music User Token** under Apple Music and tap **Connect**.

If the token expires, the sheet shows "needs reconnecting" and a **Reconnect** button; paste a fresh one. **Disconnect** deletes RoomEncore's stored sign-in; a link made in the Sonos app is left alone.

A phone-friendly sign-in is planned (roadmap item 8a.4), so you will not need the browser tools.

Without signing in, an Apple Music song still has **View album**, **View artist** and **Start Radio** ([web app guide](web-app.md#view-album-and-view-artist)). Playing from those pages uses the Apple Music link in the Sonos app; without that link songs and albums play through share links and Start Radio does not work.

If a connected account shows "Save one Apple Music favourite in the Sonos app", do that (shown for any connected account whose service is not yet linked in the Sonos app) so speakers can play from your account; until then it plays through share links.

## Other Sonos-linked services

Other services that Sonos supports can be linked and searched too. In Music accounts tap **Other services on Sonos**, then **Link** next to a service. Log in on the Sonos page, then tap **Done - I've logged in**. Services marked "Built in" need nothing.

In Search, the service chips (shown when two or more connected services can search) narrow a search to one service; **All services** searches them all.

Which services are searched is set by `ROOMENCORE_SMAPI_SERVICES`, see [Settings that matter](#settings-that-matter).

## Library

**Library** has tabs across the top that choose where to browse: **All**, then each connected service. The chips under them choose what: **Favourites** and **Playlists** (Sonos) on All, a service's own lists on its tab. The Spotify tab has **Playlists**, **Albums** and **Liked songs**, linked either way. The link button at the right of the tabs opens **Music accounts**. Tap a row to play it on the chosen speaker. Through the Sonos link, playlists and albums play whole (they can't be opened to their tracks yet), and if Sonos names its library folders differently a list may show "Nothing here yet." Add a track to a playlist from the three-dot menu (search, library, album, queue rows, now playing), or make one with **New playlist**.

## Settings that matter

- **Settings › Country** picks the Apple Music storefront. **Automatic** (the default) means `ROOMENCORE_COUNTRY` (a two-letter code) if set, else Home Assistant's country, else `us`. It is used while Apple Music is signed out (albums, artist pages, links, radio) and by Home Assistant's search action. The app's own search needs a signed-in account, whose storefront comes first.
- `ROOMENCORE_SMAPI_SERVICES` is a comma list of linked services to search (default `Spotify`). "Apple Music" is skipped there because that service does not work this way; use the Apple Music account above.
- Apple Music catalogue search is cached for 10 minutes, because Apple allows about 20 requests a minute per IP.

## Troubleshooting

- **Apple rejects the token.** The sheet says "Couldn't connect Apple Music. Check the token and try again." Copy the whole value again, with no spaces.
- **Spotify says "That link didn't work. Copy the whole address and try again."** Copy the whole address, including everything after the `?`.
- **The relay page doesn't open or doesn't come back.** Tap **Trouble signing in? Use paste instead**. Check that the redirect address for the mode you use is saved in the Spotify app. A sign-in not finished within 10 minutes expires; start again.
- **A service shows "needs reconnecting", or playing its item says "Sign in to that service again in Music accounts".** Run its connect steps again.

The routes behind these steps are in the API reference: [providers](../api.md#get-apiv1musicproviders), [connect](../api.md#post-apiv1musicaccountsproviderconnect), [complete](../api.md#post-apiv1musicaccountsprovidercomplete), [finish](../api.md#post-apiv1musicspotifyfinish) and [services](../api.md#get-apiv1musicservices).
