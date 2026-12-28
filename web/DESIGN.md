# RoomEncore design: Tinted sleeve

The app is the sleeve, and the record decides its colour. Every screen takes a muted tone from the current cover, and controls sit on frosted layers above it. The look is calm and premium: art first, dense enough that a dashboard fits on one screen.

Mode: Operate. Known patterns (bottom tabs, mini player, sheets) carry the interaction; identity lives in colour, depth and type.

## Layers (depth)

1. **Ambient**: the current cover, blurred (≈50px) and slightly saturated, behind everything. Neutral fallback when there is no art or the art can't be read.
2. **Artwork**: raised with a long, soft shadow and a faint specular edge. The loudest thing on screen.
3. **Glass**: floating layers only: mini player, tab bar, sheets, speaker tiles, queue panels. A translucent fill with backdrop blur, a light 0.5px top edge, and a soft drop shadow. Glass marks "this floats above the music"; never use it as decoration on static content.

The backdrop has two looks, chosen per device in Settings → Appearance → Background: **Artwork** (default; the art blurred at `blur(50px) saturate(1.3)`, .5 opacity, tinted by `--art`) and **Plain** (house mode's look: the cover image and blur are hidden, leaving the soft glow tinted by `--art`; `re-app[backdrop="plain"]`). Glass is the same in both. The HA panel always uses Plain via `[house]`.

When a sheet opens, the layer behind shrinks to ~0.94 and dims. The backdrop is a fixed layer outside the page; in the standalone app the document never scrolls (`re-app` is the scroller, so fixed and sticky boxes can't drift on iOS), and while a sheet or pushed page is open that scroller is locked, so neither the backdrop nor the page behind moves when the layer scrolls or bounces. Only the top pushed page is visible. A new tab starts at the top; Back from a pushed page keeps the place. The standalone app focuses its content (no ring) on load and after a tab change, so PageDown, Space and the arrows scroll; a focused field keeps focus. A tall sheet scrolls inside its own panel (a low-specificity fallback), in the HA panel too. The HA panel gets the `roomencore-sheet` event instead and locks its own scroller. Kiosk/low-power mode can turn off `backdrop-filter`; the glass fill alone must still give text contrast.

## Colour

- `--art` is an RGB triple for the glow behind the blurred cover, `62 92 118` (slate blue). The cover itself supplies the colour; nothing sets `--art` from it.
- Theme follows the system (`prefers-color-scheme`). Dark is the default look; light is a pale tint of the same art colour.
- Text on glass must reach 4.5:1 against the *composed* result. The glass fill is opaque enough to guarantee that without blur.
- Text also sits straight on the backdrop (Home headings, Now playing), so the blurred cover is toned per theme: `--amb-img` darkens it in dark and lifts it in light, `--amb-glow` sets the strength of the `--art` glow. Measure with a near-white and a near-black cover after changing either.
- Secondary text is the foreground at reduced opacity (tinted by what's behind), never a neutral grey.
- Colour never carries meaning alone: grouped speakers show a link icon and the tint, and playing shows a bars icon.

| Token | Dark | Light |
|---|---|---|
| `--bg` | `#0A1117` | `#EEF1F4` |
| `--fg` | `#EEF3F7` | `#0F1A22` |
| `--fg-2` | fg @ 68% | fg @ 74% |
| `--glass` | `rgb(18 28 37 / .72)` | `rgb(255 255 255 / .72)` |
| `--glass-edge` | `rgb(255 255 255 / .2)` | `rgb(255 255 255 / .9)` |
| `--track` | fg @ 16% | fg @ 14% |
| `--danger` | `#EA8476` | `#9E382D` |
| `--amb-img` | `brightness(.32)` | `contrast(.35) brightness(1.55)` |
| `--amb-glow` | .7 | .5 |
| `--warn` | `#D9A441` | `#A87412` |

## Type

- **Geist** (400/500), self-hosted, for everything. **Geist Mono** only for measurements: times, volume numbers, counts. Use tabular figures.
- Scale (px): 11 meta · 13 small · 15 body · 17 row title · 20 screen title · 26 now-playing title · 34 tablet title. Titles use -0.02em tracking.
- Body text never below 13px. Inputs are 16px (no iOS zoom).

## Shape and spacing

- Spacing scale: 4 · 8 · 12 · 16 · 24 · 32 · 48 (`--s1`…`--s7`). Dense by default: gaps of 8 between tiles and 12 inside them.

| Use | Value |
|---|---|
| Page gutter, compact / phone | 16px (`--s4`) + safe area (compact keeps `main`'s tighter value) |
| Page gutter, split / wide | `main`'s `clamp(16px, 3vw, 40px)` + safe area |
| Between sections on Home | 24px (`--s5`) phone, 32px (`--s6`) split / wide |
| Section title to content | 8px (`--s2`) |
| Between tiles / rows | 8px (`--s2`) |
| Inside tiles / rows | 12px (`--s3`) |
| Pill inset from gutter and tabs | 8px (`--s2`) |
| Pane gap (panes and spare column) | 24px (`--s5`) |

No raw pixel values for spacing in view CSS; use the tokens or the gutter var.

- Radius: 8 small art · 12 rows/tiles · 16 glass panels · 20 hero art · 24 sheets · pill 999.
- Grouped rows (`re-row-group`, `re-row`): a glass panel (radius 16) under a 13px uppercase heading, rows 52px tall with a hairline (`--track`) between, and a trailing value or chevron. System and Settings use them.
- Touch targets are at least 44×44px, even when the icon is drawn at 20–24px.
- Safe areas: the tab bar and sheets pad with `env(safe-area-inset-*)`.

## Shadows

- Art: `0 30px 60px -14px rgb(0 0 0 / .6)`.
- Glass: `0 12px 28px -14px rgb(0 0 0 / .55)` plus the inset top edge.
- Floating play button: `0 10px 24px -6px rgb(0 0 0 / .45)`.

## Motion

- Easing: `--ease-out: cubic-bezier(.16, 1, .3, 1)` for arrivals and `--ease-in: cubic-bezier(.4, 0, 1, 1)` for exits. Exits run at about 65% of the enter time.
- Durations: press 120ms · small state 180ms · sheet/expand 360ms · art colour crossfade 600ms.
- The one authored moment is the mini player expanding into now playing: the art grows from its mini position, and the ambient colour carries over.
- Every motion can be interrupted, and none blocks input.
- `prefers-reduced-motion`: transforms are removed, and every transition becomes a 150ms opacity fade.

## Layouts

- **Any number of speakers** (1 to 30+): speaker tiles and rows list the shown group first, then playing speakers, then the rest, each by name, and keep their places while a pointer is down. House mode and the volume card put **All** above the rows; in House mode the rows scroll inside the panel (about half the card's height) so Up next and Scenes stay in reach. With one speaker there are no grouping controls. The group sheet and scene editor offer **Select all** above three speakers. Automation summaries say "N speakers" above two.

- **Phone home**: a two-column grid of speaker tiles with inline volume, then Up next (2 rows with start times, one line each), then Recently played. It should fit on one screen without scrolling. Tiles are the same height with or without the group button, and a lone last tile in two columns fills its row. With no scenes there is no Scenes block: **New scene** is a row above **Edit Home**.
- **Covers without art**: a glyph on a `--track` square (disc, note or radio), never a blank box.
- **Changing covers**: in Now playing and the mini player the loaded cover stays under the next one until that arrives, then crossfades; a track without art, or art that fails, shows the glyph. A swipe toward a side with no neighbouring cover snaps back and still skips. Detail-page covers are `min(240px, 32dvh)`, so a short screen still shows the controls and first track.
- **Loading and empty**: every list says "Loading…" (Search: "Searching…") until the first answer, and says so when it has nothing.
- **Sheets**: a bottom sheet on phones. From 700px wide and 560px tall they become a centred dialog (640px max, rounded all round), so Settings and the speaker list never stretch across an iPad or desktop. A closed sheet is `visibility: hidden`, never just parked below the edge. Now playing stays full screen.
- **Sheet title row**: title left, a filled **Close** / **Done** right. Where the sheet asks for something (menus, naming, adding) the way out is a plain **Cancel**, never a second filled button. Only the body under the row scrolls (`.scroll` in `shared.ts`). Every sheet that fetches says "Loading…", and on failure says so with **Try again**.
- **Settings-style rows with a picker**: the Home editor shows name and source as two lines with the native select invisible on top; no picker where there is one choice.
- **Toast**: centred between the safe areas, wraps, stays about 80ms a character (3s at least).
- **Pushed pages** (album, playlist, Search) share the tab's backdrop and hide the tab they cover, so a page never shows a second background colour.
- **Dock**: its glass is denser than a sheet's so it stays readable over any content, and content scrolling under it (or under the sticky header) softens with a blur that fades out. Under 500px tall, or landscape under 700px tall and at least 600px wide (a foldable open), the mini player and the tabs share one row.
- **Side rail**: when exactly one side safe-area inset is 70px or more and the other under 40 (iPhone Duo's clock and camera column, full screen), the tabs stand in that column as a glass rail anchored to the bottom, icon over label, 52px rows. The mini player stays at the bottom of the content. Measured in JS (`device-layout.ts`, `re-app[rail]`) since `env()` works in no media query. Not in House mode or on wide. Sheets and Now playing cover it.
- **One card per track**: Home shows its now-playing card in split/wide only when no mini player is there (nothing playing).
- **Install hint**: floats above the dock, never over a header control.
- **Mini player**: a glass pill (radius 999) above the tabs, inset 8px, with art, title, play and next, that opens now playing. On split and wide it is a bar (radius 16) with previous/play/next, speakers, queue and the group volume (a 5px line with a 16px thumb, like the other sliders). Narrower than 420px it keeps title, play, next and queue. It is hidden while a sheet is open, and absent when nothing plays.
- **Split on a hinge**: with `horizontal-viewport-segments: 2` the first column is the left segment minus gutters, the gap is the hinge plus `--s5` each side, the bar starts on the right segment (`hinge-styles.ts`).
- **Two screens (a Surface Duo spanned; the iPhone Duo reports none)**: the layout is `split` however wide the span is (`deviceLayout(w, h, segments)`), never `wide`. Home sits left, the queue is open by default on the right (until the user picks otherwise), Library takes the right screen beside Home, and sheets and Now playing sit on the right screen. Nothing straddles the hinge. A single screen of it uses compact or phone.
- **Controls**: 44px minimum everywhere, including header gear and pill, inline links and volume bars. A checkbox is a round tick (several choices); `class="switch"` is an on/off switch (51×31). Both are drawn once in `shared.ts`. Grouped settings forms are one rounded block with hairlines between rows and the value at the trailing edge.
- **Wide third column**: from 1280px a third column (`.pane.spare`, `minmax(280px, 4fr)`) after Home and the tab, sticky with its own scroll, no glass; rows are `re-media-row`.
- **Status corner**: the speaker name opens the speaker switcher. A dot and "Reconnecting" or "Offline" appear when not connected.
- **Shell**: destinations Home, Library, Discover, System; bottom tabs on compact, phone and split; on wide, a 200px side menu on the right edge with Search on top; on the other layouts, Search in the header before the gear.
- **Library**: service tabs across the top (underline, 44px), kind chips under them (pill 32px drawn, 44px hit area, radius 999).
- **Now playing (wide, sideways)**: on a wide screen the title, seek bar and controls stay a 560px column under the cover. On a short landscape screen (under 700px tall, 540 to 1100px wide: a phone held sideways, either screen of a foldable) the cover sits left and the controls right, with no scroll.
- **Now playing (phone)**: full art, title, artist · album, seek bar with elapsed and remaining time, controls, speaker volume at the bottom.
- **No dead controls** (every player): the seek or progress bar and times show only for a track with a duration, never for TV. A station shows a small quiet "Live" label (dot and text, `--fg-2`, no animation) in the same space, so the controls don't move. Previous, next, shuffle and repeat are hidden when nothing is queued behind the track (station, episode, TV); play stays centred.

## Dashboard cards

- A card is as wide as its column (250px and up), so it adapts with container queries, never the viewport. In a narrow column things give way in this order: the status text beside a speaker's name, the queue's start times, then small covers. The room player's volume takes its own row. Names, titles and the transport stay.
- A failed load says so with **Try again**.
- House mode has no blur, so under the phone tab bar the content fades into `--bg`.

## Icons

Tabler outline icons, inlined as SVG, with 1.75 stroke. Use one family only.

## Refuse

- Spotify green on black; Spotify or Sonify look, logo, colours, icons, wording or assets. Borrowing structural layout patterns is allowed (8a.3).
- Eyebrow labels above headings, gradient text, emoji icons, and same-size icon cards.
- Glass on content that doesn't float.
