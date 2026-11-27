# RoomEncore design: Tinted sleeve

The app is the sleeve, and the record decides its colour. Every screen takes a muted tone from the current cover, and controls sit on frosted layers above it. The look is calm and premium: art first, dense enough that a dashboard fits on one screen.

Mode: Operate. Known patterns (bottom tabs, mini player, sheets) carry the interaction; identity lives in colour, depth and type.

## Layers (depth)

1. **Ambient**: the current cover, blurred (≈50px) and slightly saturated, behind everything. Neutral fallback when there is no art or the art can't be read.
2. **Artwork**: raised with a long, soft shadow and a faint specular edge. The loudest thing on screen.
3. **Glass**: floating layers only: mini player, tab bar, sheets, room tiles, queue panels. A translucent fill with backdrop blur, a light 0.5px top edge, and a soft drop shadow. Glass marks "this floats above the music"; never use it as decoration on static content.

The backdrop has two looks, chosen per device in Settings → Appearance → Background: **Artwork** (default; the art blurred at `blur(50px) saturate(1.3)`, .5 opacity, tinted by `--art`) and **Plain** (house mode's look: the cover image and blur are hidden, leaving the soft glow tinted by `--art`; `re-app[backdrop="plain"]`). Glass is the same in both. The HA panel always uses Plain via `[house]`.

When a sheet opens, the layer behind shrinks to ~0.94 and dims. Kiosk/low-power mode can turn off `backdrop-filter`; the glass fill alone must still give text contrast.

## Colour

- `--art` is an RGB triple taken from the cover (average colour, clamped to medium lightness). Fallback `62 92 118` (slate blue).
- Theme follows the system (`prefers-color-scheme`). Dark is the default look; light is a pale tint of the same art colour.
- Text on glass must reach 4.5:1 against the *composed* result. The glass fill is opaque enough to guarantee that without blur.
- Secondary text is the foreground at reduced opacity (tinted by what's behind), never a neutral grey.
- Colour never carries meaning alone: grouped rooms show a link icon and the tint, and playing shows a bars icon.

| Token | Dark | Light |
|---|---|---|
| `--bg` | `#0A1117` | `#EEF1F4` |
| `--fg` | `#EEF3F7` | `#0F1A22` |
| `--fg-2` | fg @ 68% | fg @ 66% |
| `--glass` | `rgb(18 28 37 / .72)` | `rgb(255 255 255 / .72)` |
| `--glass-edge` | `rgb(255 255 255 / .2)` | `rgb(255 255 255 / .9)` |
| `--track` | fg @ 16% | fg @ 14% |
| `--danger` | `#D2604F` | `#B4483C` |

## Type

- **Geist** (400/500), self-hosted, for everything. **Geist Mono** only for measurements: times, volume numbers, counts. Use tabular figures.
- Scale (px): 11 meta · 13 small · 15 body · 17 row title · 20 screen title · 26 now-playing title · 34 tablet title. Titles use -0.02em tracking.
- Body text never below 13px. Inputs are 16px (no iOS zoom).

## Shape and spacing

- Spacing scale: 4 · 8 · 12 · 16 · 24. Dense by default: gaps of 8 between tiles and 12 inside them.
- Radius: 8 small art · 12 rows/tiles · 16 glass panels · 20 hero art · 24 sheets · pill 999.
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

- **Phone home**: compact now-playing card (art 64, title, group chip, progress with "Next:", play/pause), then a two-column grid of room tiles with inline volume, then Up next (2 rows with start times), then Recently played. It should fit on one screen without scrolling.
- **Tablet landscape (≥ 900px wide)**: now playing on the left; rooms and the queue in glass panels on the right.
- **Now playing (phone)**: full art, title, artist · album, seek bar with elapsed and remaining time, controls, room volume at the bottom.

## Icons

Tabler outline icons, inlined as SVG, with 1.75 stroke. Use one family only.

## Refuse

- Spotify green on black, Spotify or Sonify layouts, wording or logo.
- Eyebrow labels above headings, gradient text, emoji icons, and same-size icon cards.
- Glass on content that doesn't float.
