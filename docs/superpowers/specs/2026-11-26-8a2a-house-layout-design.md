# 8a.2a House dashboard: layout and HA side — design

Date: 2026-11-26 · Roadmap item 8a.2 (first of three slices) · Decisions 116–119

## Intent

The owner's "House" dashboard is a showcase for RoomEncore that sits a little apart from the
project. Its Music page embeds the full `roomencore-panel` (decision 62). The owner wants
the page to look finished. It should run on RoomEncore alone, with nothing left from Sonora.
This slice fixes the layout and the HA wiring. The feature work comes in the next slices:
8a.2b (panel features) and 8a.2c (audio format badges).

## Goals

- **The rename.** The dashboard's sidebar title becomes **House dashboard**.
- **No dead space under the mini-player.** The scroll padding at the bottom of a tab matches
  the real height of the dock (mini-player plus volume row). Today it is a fixed number, which
  is wrong on most screens. In house mode on wide screens it is 170px, against a dock of
  about 140px.
- **No darker bar at the bottom of Home.** The page fills the screen edge to edge. The owner
  sees the bar on iPhone only (HA app), not on iPad, which points at the bottom safe area.
- **As flexible as possible (owner, 2026-11-26).** The house layout follows the space the
  panel actually gets, not a list of devices. Every size the house layout depends on is
  measured or fluid, so a new screen size needs no new rule.
- **Headings and Back clear the group pill.** On Search and Library the tab heading sits on
  the same row as the group pill instead of below it. On a pushed page, such as a playlist,
  the Back button no longer overlaps the pill.
- **RoomEncore entities.** The House card's room rows, its now-playing chip and its "sessions"
  read and control the `media_player.roomencore_*` entities instead of the plain Sonos ones.
- **Sonora removed.** This covers:
  - the `sonora` view on `house-dashboard`;
  - the card's default `music` link;
  - the "Music · Sonora" option in the More sheet. The Music page already is the RoomEncore
    panel.
- **Roadmap updates:**
  - sub and surround EQ (server, API and panel) is part of 8a.2b;
  - a new idea for later review: switch Spotify between the owner's Developer app and the
    Sonos-linked account.

## Non-goals

- No new panel features. Suggestions, an easier EQ, the playlist overview and the search
  service picker are 8a.2b. Format badges are 8a.2c.
- The URL `/house-dashboard` does not change (owner's pick).
- Rooms the RoomEncore server doesn't have stay out of scope. `media_player.kitchen` is a
  speaker that isn't a Sonos, and it is dropped from the music rows.

## Anti-goals

- Breaking the TV page. The soundbar's sound-source switch (`select_source`) stays on the Sonos
  entity `media_player.living_room`, because the RoomEncore entities have no `source_list`.
- Changing how the web app looks outside house mode.

## Approaches

- **A. Title-only rename (picked by the owner).** Rename the title. Fix the layout in the
  panel's house-mode CSS, and swap entities in the House card. Nothing that links to the
  dashboard breaks.
- **B. Also move the URL to `/minimalist-dash`.** HA can't rename a URL path, so this means
  copying the dashboard and deleting the old one. It also means updating the card defaults and
  notes. That is a lot of risk for a cosmetic gain.

## Design

**1. Dock-aware bottom padding (`web/src/app-root.ts`).**
- A `ResizeObserver` on `.dock` writes the dock's height plus its bottom offset to `--dock-h`
  on the host.
- The bottom padding of `main` and `.push` becomes `calc(var(--dock-h, 0px) + 16px)`. This
  replaces the fixed 240px (phone) and 170px (wide) in house mode, and the matching values
  outside house mode.
- With no mini-player, `--dock-h` is 0 and there is no padding (decision 116).

**2. Full-height Home (iPhone).** The bar shows on iPhone only, so the likely cause is the
bottom safe area (home indicator) in the HA app:
- the panel's height `calc(100dvh - var(--header-height))` and the House card's music page
  stop above `env(safe-area-inset-bottom)`, so HA's darker view background shows there;
- or the card's page is shorter than the view.
- Reproduce at 390×844 with a simulated bottom inset first, then fix at the cause: the panel
  background (and the ambient layer) runs to the screen's bottom edge, and only the content
  and dock keep the inset as padding.
- Check: nothing shows the HA view background between the last content and the bottom edge,
  on iPhone and on iPad.

**2b. Flexible layout (decision 117).**
- The one viewport breakpoint in house mode (`@media (min-width: 700px)` in `app-root.ts`)
  becomes a container query on the panel host (`container-type: inline-size`), the way
  `house-home.ts` already works. The panel switches between the phone and wide layouts by
  the width HA gives it, not by the screen's width, so it behaves inside any card or view.
- Fixed spacing and type sizes in house mode use `clamp()` against container units where
  they scale with size (heading, gutters, dock width). Touch targets keep a 44px minimum.
- The dock, the nav rail and the safe areas are measured (`--dock-h`, `env()` insets), never
  hard-coded.
- The header row (group pill, heading, Back) wraps instead of overlapping when it runs out
  of width.

**3. Headings and the group pill (house mode).**
- On Search and Library the tab `<h1>` moves into the header row next to the group pill,
  left-aligned after it. This saves a row (also decision 117).
- On pushed pages the Back button goes below the header row, instead of in the absolutely
  positioned slot it shares with the pill.

**4. House card on RoomEncore entities (`/config/pyscript_lib/house-dashboard-card.js`).**
- Each `ROOMS` entry gets its `media` changed:
  - Living Room → `media_player.roomencore_living_room`;
  - Kitchen → `media_player.roomencore_kitchen`;
  - Bathroom → `media_player.roomencore_bathroom`.
- `MEDIA` becomes those three.
- `TV.sound` stays `media_player.living_room` (anti-goal).
- The RoomEncore entities already expose `group_members`, volume, title, artist and
  `entity_picture`, so the session and ranking code keeps its logic.
- Bump `VERSION`, deploy as the inline resource `751f57f9f1bf40ed99d085f6eb85b7be`, and back
  up first (house rules) (decision 118).

**5. Remove Sonora and rename.** After an explicit go-ahead from the owner:
- delete view 1 (`sonora`) from `house-dashboard`;
- drop the `music` default and the "Music · Sonora" option. The Music entry in the More sheet
  slides to the Music page instead;
- set the dashboard title to "House dashboard" (decision 119).

Then update `/config/notes/dashboard.md` and add a line to `CHANGELOG.md`.

**6. Docs.**
- `docs/roadmap.md`:
  - mark 8a.2 as split into a/b/c;
  - add sub (only when the system has one) and surround (music and TV levels) EQ to 8a.2b;
  - add the Spotify account switch to the ideas table.
- Note in `docs/` (the dashboard card guide) that house mode pads by the dock height.
- Add decisions 116–119 to `docs/decisions-2026-11-24.md`.

## Testing

- Web: a unit test that `--dock-h` follows the dock's size, and that it is 0 when there is no
  dock.
- Check by hand in the local card-dev page and on the live House dashboard:
  - phone 390×844 with a bottom safe-area inset;
  - iPad 6th gen landscape 1024×768 and portrait 768×1024 (the owner's iPad);
  - wall 1080×810;
  - a slow drag of the window width from 320px to 1400px: no overlap, no jump in padding,
    one clean switch between phone and wide layout.
- At each size, check Home, Search, Library, a pushed playlist, and with and without the
  mini-player.
- HA: switching rooms, the now-playing chip, volume and "Play" from a room page all act on
  the RoomEncore entities. TV sound-source switching still works.

## Left to the builder

- The exact header markup for the moved heading.
- Whether the observer lives in `app-root` or a small helper module (keep files small).
