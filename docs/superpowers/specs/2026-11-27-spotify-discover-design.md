# Spotify on Discover

**Why:** Discover only shows radio. Spotify's own playlists (Discover Weekly, mixes, charts) should be one tap away.

**Approaches:** Sonos-linked Spotify through SMAPI browse (picked), because a live check on 2026-11-27 returned these menus. The Spotify Web API (rejected) no longer gives new apps editorial or algorithmic playlists.

**Found in the check:** the SMAPI root has `featured_pls`, `charts`, `new_releases`, `genres_and_moods` (ids `spotify:category:…`) and `yourmusic_root` → `playlists`. Discover Weekly and Release Radar sit in the "Discover" category. There is no Daily Mix or "Made for you" container. Spotify-made playlists have ids starting `37i9dQZ`.

**Design**
- Discover shows the Radio shelf as today, then these shelves in order:
  1. **Made for you**: the contents of the "Discover" category.
  2. **Your mixes**: the user's playlists whose id starts with `37i9dQZ`.
  3. **Popular playlists** (`featured_pls`).
  4. **Charts** (`charts`).
  5. **New releases** (`new_releases`).
  6. **Genres and moods**: categories shown as tiles of kind `shelf`. Tapping one opens its playlists through the existing `children` route.
- The server adds `GET /api/v1/music/{provider}/discover` → `{shelves: Shelf[]}` (same shape as `/home`), plus `children()` on the SMAPI provider for categories.
- A shelf is shown only when the SMAPI Spotify link is `connected` and that shelf has items. A failing shelf is skipped and doesn't sink the page.
- Docs: `docs/api.md` (the route) and `docs/guides/web-app.md` (Discover).

**Non-goals:** the Web API provider, a Daily Mix hub, radio sources.

**Builder's call:** the category container ids are matched by title "Discover". Use 20 items per shelf.
