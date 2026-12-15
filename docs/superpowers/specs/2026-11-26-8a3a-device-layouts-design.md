# 8a.3a Device layouts: design

Roadmap 8a.3 (i). Owner away; calls made under the standing approval and logged in
`the away-decisions log (not kept)`.

## Intent

The web app has one shell: a phone layout (a single column with a bottom tab bar). It was stretched to fill an
dual-screen phone, an iPad or a desktop window. This slice picks a layout per device class from the space the app actually
gets, so every class gets a layout that suits it. This applies to the standalone app and to the app inside the card.

## Goals

- Four layouts, picked from the app's own width and the visible height. The pick never uses the user-agent.
  - `phone`: today's layout.
  - `compact`: dual-screen phone closed and other squat or very narrow screens.
  - `split`: dual-screen phone open and tablets in portrait.
  - `wide`: desktops and tablets in landscape.
- The standalone app needs no container to query. `re-app` measures itself and reflects `layout="…"`.
- Small files. The rule and the watcher live in `device-layout.ts`, and the layout CSS lives in `layout-styles.ts`.

## Non-goals

- New views. Split and wide reuse `re-home`, the inline `re-queue` (the queue card's mode), `re-search` and
  `re-library`.
- Changing House mode's phone and wide@700 design (decision 117). House mode only gains `compact`.
- Drag-to-resize panes, or a third column.

## Breakpoints

The rule takes `w`, the width of `re-app`, and `h`, the smaller of `re-app`'s height and `innerHeight`.

| Layout | Rule | Typical device (CSS px) |
|---|---|---|
| `wide` | `w ≥ 1024` | Desktop window, iPad landscape (1180×820) |
| `split` | `600 ≤ w < 1024` and `h ≥ 500` | Duo open (669×951), iPad portrait (820×1180) |
| `compact` | `w < 360`, or `w < 600` and `h < 1.6·w` | Duo closed (466×678; about 466×560 in Safari) |
| `phone` | everything else | iPhone (402×874), and landscape phones (`h < 500`) |

Notes on the rule:
- A width of 0, meaning the app has not been laid out yet, counts as `phone`.
- The Duo's sizes come from the simulator's device profile:
  - outer screen: 1398×2034 px at 3x, which is 466×678 pt;
  - inner screen: 2007×2853 px at 3x, which is 669×951 pt.
- The `1.6·w` ratio separates the closed Duo, whose height is about 1.2 to 1.45 times its width, from phones, which
  are about 1.9 to 2.2 times. No phone is 466px wide, so a width check alone would not separate the two.

## What each layout does

- **phone**: unchanged.
- **compact**:
  - 12px gutters instead of 16px;
  - a 26px title instead of 34px;
  - a slimmer tab bar (10px labels, 52px buttons) that sits 4px from the edges;
  - in House mode, 44px rail circles.
- **split** (standalone look only):
  - Two panes. On the left, Home (now playing, rooms, scenes) in a pane that stays in view while you scroll and has
    its own scroll.
  - On the right, the current tab. On Home that is the live Queue (inline).
  - The mini player is hidden, because the left pane shows what is playing.
  - The bottom tab bar stays.
- **wide**:
  - a persistent 200px side navigation on the left, with icon and label in a row;
  - the same two panes to its right, capped at 1200px and centred;
  - fluid gutters `clamp(16px, 3vw, 40px)`;
  - the bottom dock is empty, so the dock height is 0;
  - pushed album and playlist pages start to the right of the side navigation.

## Approaches considered

1. **Container queries on `body`/`html`.** The standalone app has no sized container. Making `body` one turns it
   into the containing block for `position: fixed`, so the dock and the sheets would scroll with the document.
   Rejected.
2. **`@media` for standalone plus `@container` for the card.** This needs two copies of every rule, and media
   queries see the screen, not the card. Rejected.
3. **Measure and reflect an attribute.** **Picked.** A ResizeObserver on `re-app` plus window resize (the
   `watchHeight` pattern, decision 116) runs a pure `deviceLayout(w, h)` and reflects `layout`.
   - It works the same standalone and in the card.
   - It can use height and ratio, which a width-only container query cannot.
   - It can change the DOM (the second pane), which CSS alone cannot.
   - It is unit-testable.
