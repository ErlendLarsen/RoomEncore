import { css } from "lit";

/** re-app's device-class rules (decision 128). The `layout` attribute comes from device-layout.ts. Split and wide
 *  are the standalone look only; House mode keeps its phone/wide@700 design and gains compact (decision 129). */
export const layoutStyles = css`
  /* Compact (iPhone Duo closed, squat or very narrow windows): tighter type, gutters and tab bar. */
  :host([layout=compact]:not([house])) header {
    padding: calc(var(--sa-t) + var(--s1)) calc(var(--sa-r) + var(--s3)) var(--s1) calc(var(--sa-l) + var(--s3)); }
  :host([layout=compact]:not([house])) main,
  :host([layout=compact]:not([house])) .push { padding-left: calc(var(--sa-l) + var(--s3)); padding-right: calc(var(--sa-r) + var(--s3)); --bleed: var(--s3); }
  :host([layout=compact]:not([house])) h1 { font-size: 26px; margin: var(--s3) 0; }
  :host([layout=compact]:not([house])) .dock { left: calc(var(--sa-l) + var(--s1)); right: calc(var(--sa-r) + var(--s1));
    bottom: calc(var(--sa-b) + var(--s1)); gap: var(--s1); }
  :host([layout=compact]:not([house])) nav { padding: 2px 0; }
  :host([layout=compact]:not([house])) nav button { font-size: 11px; min-width: 52px; --icon: 20px; }
  :host([layout=compact][house]) header h1 { font-size: 24px; }
  :host([layout=compact][house]) nav button i { width: 44px; height: 44px; --icon: 20px; }

  /* A short screen, or a low landscape one (iPhone Duo open): the mini player and the tabs share one row instead of stacking, so content keeps the height. */
  @media (max-height: 500px), (orientation: landscape) and (max-height: 699px) and (min-width: 600px) {
    :host([layout=phone]:not([house])) .dock, :host([layout=compact]:not([house])) .dock { grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
    :host([layout=phone]:not([house])) nav, :host([layout=compact]:not([house])) nav { padding: 2px var(--s2); gap: 0; }
    :host([layout=phone]:not([house])) h1 { font-size: 26px; margin: var(--s3) 0 var(--s2); }
    :host([layout=split]:not([house])) .dock { grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
    :host([layout=split]:not([house])) nav { padding: 2px var(--s2); gap: 0; }
    :host([layout=split]:not([house])) nav button { min-width: 52px; }
  }

  /* Split and wide: Home (now playing, speakers) in a pane that stays in view, beside the tab or the live queue. */
  .panes { display: grid; grid-template-columns: minmax(280px, 5fr) minmax(0, 7fr); gap: var(--s5); align-items: start; }
  .panes[data-spare] { grid-template-columns: minmax(280px, 5fr) minmax(280px, 7fr) minmax(280px, 4fr); }
  /* One pane: Home without the queue, or the Library. */
  .panes[data-solo] { grid-template-columns: minmax(0, 1fr); }
  .panes[data-solo][data-spare] { grid-template-columns: minmax(0, 12fr) minmax(280px, 4fr); }
  .pane.side, .pane.spare { min-width: 0; overflow-x: hidden; --bleed: 0px; position: sticky; top: var(--head-h, 52px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
    max-height: calc(100dvh - var(--head-h, 52px) - var(--dock-h, 0px) - var(--s4)); }
  .pane.side::-webkit-scrollbar, .pane.spare::-webkit-scrollbar { display: none; }
  /* These panes scroll inside themselves, so their last line fades out rather than being cut off by a hard edge. */
  .pane.side, .pane.spare { padding-bottom: var(--s4); -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s4)), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s4)), transparent); }
  .pane.main { min-width: 0; }
  .pane.main re-queue { display: block; height: calc(100dvh - var(--head-h, 52px) - var(--dock-h, 0px) - var(--s4)); }
  :host([layout=split]:not([house])) header { padding-left: calc(var(--sa-l) + var(--s5)); padding-right: calc(var(--sa-r) + var(--s5)); }
  :host([layout=split]:not([house])) main { padding-left: calc(var(--sa-l) + var(--s5)); padding-right: calc(var(--sa-r) + var(--s5)); }
  :host([layout=split]:not([house])) .dock { left: 50%; right: auto; width: min(560px, calc(100% - var(--s4))); transform: translateX(-50%); }
  @media (orientation: landscape) and (max-height: 699px) and (min-width: 600px) {
    :host([layout=split]:not([house])) .dock { width: min(960px, calc(100% - var(--s4))); }
  }

  /* Wide: a persistent side navigation on the right edge, content beside it, capped at 1440px with fluid gutters, and an empty dock. */
  :host([layout=wide]:not([house])) { --side-w: 200px; --gut: clamp(16px, 3vw, 40px); }
  :host([layout=wide]:not([house])) .stage { padding-right: calc(var(--sa-r) + var(--side-w)); }
  :host([layout=wide]:not([house])) header,
  :host([layout=wide]:not([house])) main { box-sizing: border-box; max-width: 1440px; margin: 0;
    padding-left: calc(var(--sa-l) + var(--gut)); padding-right: var(--gut); }
  :host([layout=wide]:not([house])) header { padding-top: calc(var(--sa-t) + var(--s3)); }
  :host([layout=wide]:not([house])) .push { left: 0; right: calc(var(--sa-r) + var(--side-w));
    padding-left: calc(var(--sa-l) + var(--gut)); padding-right: var(--gut); }
  :host([layout=wide]:not([house])) .dock { left: calc(var(--sa-l) + var(--gut)); right: calc(var(--sa-r) + var(--side-w) + var(--gut));
    max-width: calc(1440px - 2 * var(--gut)); }
  :host([layout=wide]:not([house])) nav { position: fixed; top: calc(var(--sa-t) + var(--s3)); right: calc(var(--sa-r) + var(--s3)); left: auto;
    width: calc(var(--side-w) - 2 * var(--s3)); box-sizing: border-box; flex-direction: column; justify-content: flex-start;
    gap: 2px; padding: var(--s2); }
  :host([layout=wide]:not([house])) nav button { flex-direction: row; justify-content: flex-start; gap: var(--s3);
    min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: var(--r-tile); font-size: 15px; --icon: 20px; }
  :host([layout=wide]:not([house])) nav button[aria-current="page"] { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  :host([layout=wide]:not([house])) nav .find { margin-bottom: var(--s3); }
  /* Header: the first right-hand button takes the free space (lead), the rest sit against it (after). Classes, not sibling selectors,
     so a Lit comment marker between buttons can't change the result. */
  header .lead { margin-left: auto; }
  header .after { margin-left: var(--s2); }

  /* A side column the system keeps to itself (iPhone Duo): the tabs stand in it, anchored to the bottom (its top holds the
     clock and camera). Content already stops at the column through --sa-l/--sa-r. Last, so it beats every layout above. */
  :host([rail]:not([house])) nav { position: fixed; bottom: calc(var(--sa-b) + var(--s2)); flex-direction: column;
    gap: var(--s1); padding: var(--s1); box-sizing: border-box; }
  :host([rail=right]:not([house])) nav { right: var(--s2); left: auto; width: calc(var(--sa-r) - 2 * var(--s2)); }
  :host([rail=left]:not([house])) nav { left: var(--s2); right: auto; width: calc(var(--sa-l) - 2 * var(--s2)); }
  :host([rail]:not([house])) nav button { min-width: 0; width: 100%; min-height: 52px; }
  /* The tabs no longer hold the bottom inset: with nothing playing the dock is empty. */
  :host([rail]:not([house])) main, :host([rail]:not([house])) .push { padding-bottom: calc(max(var(--dock-h, 0px), var(--sa-b)) + var(--s4)); }
  /* Only the mini player is left in the dock: the whole content width. */
  :host([rail]:not([house])) .dock { grid-template-columns: minmax(0, 1fr);
    left: calc(var(--sa-l) + var(--s2)); right: calc(var(--sa-r) + var(--s2)); width: auto; max-width: 960px;
    margin-inline: auto; transform: none; }
`;
