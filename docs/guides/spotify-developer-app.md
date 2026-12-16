# Spotify with your own developer app

Linking Spotify through your own developer app gives RoomEncore the full feature set: open and edit your playlists, liked songs, save from the player and recently played. The Sonos link keeps working alongside it. You set it up once, in about five minutes. It costs nothing, and you need a Spotify account.

Spotify changes its dashboard now and then, so a label may differ a little from the steps below.

## 1. Create the app

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and log in with your Spotify account. Accept the developer terms if asked.
2. Choose **Create app**.
3. Give it a name and a short description, for example "RoomEncore". The name only shows to you.
4. Under **Redirect URIs**, add both addresses (copy them from the RoomEncore sheet, or from here), pressing **Add** after each:
   - `https://erlendlarsen.github.io/RoomEncore/spotify-callback/` for one-tap sign-in.
   - `http://127.0.0.1:8585/callback` for the paste fallback.
5. Under **Which API/SDKs are you planning to use?**, tick **Web API**.
6. Accept the terms and choose **Save**.

## 2. Copy the Client ID

Open the app, then **Settings**. Copy the **Client ID**. You don't need the client secret.

## 3. Link it in RoomEncore

1. Open RoomEncore's **Music accounts** sheet (Library, then Music services).
2. Under Spotify, tap **Add playlist editing and saving**.
3. Paste the Client ID and tap **Continue**.
4. Log in on the Spotify page that opens and approve. You come back to RoomEncore, which finishes the link.

If it doesn't come back, tap **Trouble signing in? Use paste instead**. After you approve, the browser shows a page that won't load, at an address starting with `127.0.0.1`. That is expected: copy the whole address and paste it into RoomEncore.

## Good to know

- A new app starts in Spotify's development mode, which allows the app owner and up to five other accounts you add by hand under **User management** in the app. Link with the account that owns the app.
- Open RoomEncore on its own address (for example `https://<your-host>:8584`) for one-tap sign-in. Behind a path prefix such as Home Assistant ingress it uses the paste step.
- **Disconnect** in the Music accounts sheet removes RoomEncore's stored sign-in. You can also remove the app's access in your Spotify account settings.

## Troubleshooting

- **Invalid redirect URI** on Spotify's page: the address isn't saved in the app, or differs by a character. Copy it again, including the trailing `/` on the first one, and save.
- **Nothing happens after approving:** tap **I've approved it**, or use the paste step.
- **The first attempt fails and the second works:** try again, and if it keeps happening, tell us in an issue with what you saw.
