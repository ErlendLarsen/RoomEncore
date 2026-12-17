import { css } from "lit";

/** Dual-screen devices (iPhone Duo open, Surface Duo) in the split layout: one column per screen, nothing under the hinge.
 *  CSS only; without segment support the media query never matches and split keeps its 5fr / 7fr columns. */
export const hingeStyles = css`
  @media (horizontal-viewport-segments: 2) {
    :host([layout=split]:not([house])) .panes {
      grid-template-columns:
        max(0px, calc(env(viewport-segment-right 0 0, 50vw) - var(--sa-l) - 2 * var(--s5)))
        minmax(0, 1fr);
      column-gap: calc(env(viewport-segment-left 1 0, 50vw) - env(viewport-segment-right 0 0, 50vw) + 2 * var(--s5));
    }
    /* Each pane belongs to one screen: a shelf's full-bleed scroller must not run across the fold. */
    :host([layout=split]:not([house])) .pane { overflow-x: clip; }
    :host([layout=split]:not([house])) .dock {
      left: calc(env(viewport-segment-left 1 0, 50vw) + var(--s2)); right: calc(var(--sa-r) + var(--s2));
      width: auto; transform: none;
    }
  }
`;
