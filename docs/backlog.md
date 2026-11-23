# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Settings automation
- Apple Music country is set by hand (`country` option, add-on default `no`). Set it automatically instead: when an Apple account is connected, use its storefront. Otherwise use Home Assistant's configured country (Supervisor `core/info`), and keep the manual option only as an override.

## Music accounts and Spotify (from the M3 v2 live test, 2026-11-23)
- Accounts sheet: the "own developer app" Client ID field only shows while Spotify is not connected. Someone linked via Sonos can't switch to a dev app without disconnecting first, and the sheet doesn't say so.
- Dev-app connect needs the user to paste back the address they land on (the redirect goes to `127.0.0.1`). It works, but it's the roughest step. A hint about what to copy would help, or a hosted redirect page if we ever have one.
- Spotify's Feb 2026 API: playlist removes must not send `snapshot_id`, because with it Spotify answers 200 and removes nothing. Removing one copy of a duplicated track is no longer possible on Spotify, since a remove deletes every copy of that URI. The snapshot Spotify returns right after an edit can be stale.
- Sonos-link (SMAPI) Spotify is search-only. Its tracks are edited through Sonos playlists, which the add sheet offers, and "New playlist" now goes to Sonos. Search through the Sonos link hasn't been live-tested; the live run searched through the dev app, which gives the same refs.
