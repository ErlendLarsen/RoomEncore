# UI polish and iPhone Duo — plan

One branch, one commit per section, each checked at every size below before the next starts.

## Sizes (CSS px)

| Device | Size | Notes |
|---|---|---|
| Phone | 402×874 | |
| Duo outer, Safari | 382×580–618, landscape 594×368–406 | WebKit's figures |
| Duo outer, full screen | 466×678 | safe area: right 84, bottom 34 (measured, iOS 27.3 simulator) |
| Duo inner, Safari | 951×585–620, portrait 669×867–902 | |
| Duo inner, full screen | 669×951 panel | measure with `tools/duo-sim` |
| iPad | 1180×820 | |
| Desktop | 1440×900 | |

Hinge media queries and device posture are behind Safari feature flags on the Duo, so no layout may depend on them.

## Sections

1. **Player states.** No time bar, times, shuffle or repeat where they cannot work (station, TV); "Live" for a station. The full player fits short landscape screens with no scroll.
2. **Shell.** Use the Duo's side column for the tabs (Apple: controls on the side). One now-playing surface per screen in split and wide. Mini-player volume shows a thumb.
3. **Home.** Empty scenes, speaker tile alignment, cover fallback.
4. **Library, Discover, Search, System.** Empty, loading and error states; alignment.
5. **Sheets and Settings.** Home section editor, sheet heights, lazy Settings content.
6. **Home Assistant cards.** Same player-state rules; tight columns.
7. **Light mode, contrast, motion.** Measured contrast on white and dark covers; reduced motion.

Rules for every section: failing test first; tokens from `theme.css` and styles from `shared.ts`; 44px targets; docs in the same commit.
