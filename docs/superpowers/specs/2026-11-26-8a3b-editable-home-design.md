# 8a.3b Editable Home: design

Roadmap 8a.3 (ii). Owner away; calls made under the standing approval and logged in
`docs/superpowers/away-decisions-2026-11-26.md`.

## Intent

Home shows a fixed set of shelves: the two play-history shelves ("Usually played now", "Recently played") and then
whatever each connected provider's `home()` returns. The user cannot hide one, reorder them or say "recently played
from Apple Music, not Spotify". This slice makes Home a list of sections the user edits.

## Model

A **section** is `{kind, provider}`.

| Kind | What it shows | Offered by |
|---|---|---|
| `recent` | Recently played | `roomencore` (play history), any provider with `RECENT` |
| `suggestions` | Suggestions | `roomencore` ("Usually played now"), any provider with `RECOMMENDATIONS` |
| `playlists` | The first page of the provider's playlist library | providers with `LIBRARY` and a `playlist` or `playlists` library kind |
| `favourites` | The first page of Sonos favourites | providers with `LIBRARY` and a `favourites` library kind |

`roomencore` is a pseudo-provider for play history, not in the registry.

Each provider's `home()` shelves are tagged with a `section` (`recent` or `suggestions`; the default is
`suggestions`). Apple's "Recently played" and Spotify's are `recent`; Apple's station and recommendations are
`suggestions`. `home()` is called once per provider per request, however many sections use it.

## Layout setting

- Stored as `home_layout` in the settings table: an ordered list of sections. A section not in the list is hidden.
- When nothing is stored, the **default** is computed live: `roomencore` suggestions, `roomencore` recent, then for
  each provider (registry order) its `recent` then its `suggestions` when it has the capability. This is today's
  Home, except Apple's "Recently played" moves before its station.
- A stored section whose provider is gone or not connected is kept but renders nothing.

## API

- `GET /api/v1/settings/home` → `{sections, custom, options}`. `options` lists every offered `{kind, provider,
  provider_name, status}`.
- `PUT /api/v1/settings/home` `{sections}` → same shape. 400 on a duplicate or on a provider that does not offer the
  kind; 422 on an unknown kind or more than 20 sections. Sends `settings_changed`.
- `DELETE /api/v1/settings/home` → back to the default, same shape. Sends `settings_changed`.
- `GET /api/v1/music/home` follows the layout; each shelf gains `section`.

## Web

A "Home" block in Settings (`re-home-editor`, own file): one row per shown section with up/down, a provider select
(only providers offering that kind) and a hide button; an "Add" select of hidden options; "Reset to default".
Every change saves at once. The app reloads Home's shelves on `settings_changed`.

## Non-goals

- A startup page you pick (follow-up). Per-section item counts or titles. Album/artist library sections.
- Per-device or per-user layouts: the layout is household-wide like the other settings.
