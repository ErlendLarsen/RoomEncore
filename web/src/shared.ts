import { css } from "lit";

/** Pieces every view uses: glass layer, icon sizing, focus ring, press feedback. */
export const shared = css`
  /* Safe areas: Home Assistant publishes --safe-area-inset-*; the web app falls back to env(). */
  :host { color: var(--fg); font-family: var(--font);
    --sa-t: var(--safe-area-inset-top, env(safe-area-inset-top, 0px));
    --sa-b: var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px));
    --sa-l: var(--safe-area-inset-left, env(safe-area-inset-left, 0px));
    --sa-r: var(--safe-area-inset-right, env(safe-area-inset-right, 0px)); }
  svg { width: var(--icon, 22px); height: var(--icon, 22px); stroke-width: 1.75; flex: none; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer;
    min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center;
    gap: 6px; touch-action: manipulation; -webkit-tap-highlight-color: transparent;
    transition: transform var(--t-press) var(--ease-out), opacity var(--t-press) var(--ease-out); }
  button:active { transform: scale(.96); }
  button:disabled { opacity: .45; cursor: default; transform: none; }
  :focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; border-radius: 8px; }
  .glass { background: var(--glass); -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur);
    border-radius: var(--r-panel); box-shadow: var(--shadow-glass); }
  .mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .num { font-family: var(--font); font-variant-numeric: tabular-nums; }
  .muted { color: var(--fg-2); }
  /* Browser surfaces, themed once for every view: slim scrollbars in the app's own colours. */
  * { scrollbar-width: thin; scrollbar-color: var(--track) transparent; }
  /* A checkbox is a round tick (a choice among several); a checkbox with class "switch" is an on/off switch. */
  input[type=checkbox] { -webkit-appearance: none; appearance: none; flex: none; display: inline-grid; place-content: center;
    width: 24px; height: 24px; margin: 0; padding: 0; border-radius: 50%; border: 1.5px solid var(--fg-2); background: transparent; cursor: pointer;
    transition: background var(--t-state) var(--ease-out), border-color var(--t-state) var(--ease-out); }
  input[type=checkbox]::after { content: ""; width: 11px; height: 6px; border: 2px solid var(--bg); border-top: 0; border-right: 0;
    transform: translateY(-1px) rotate(-45deg) scale(0); transition: transform var(--t-state) var(--ease-out); }
  input[type=checkbox]:checked { background: var(--fg); border-color: var(--fg); }
  input[type=checkbox]:checked::after { transform: translateY(-1px) rotate(-45deg) scale(1); }
  input[type=checkbox].switch { position: relative; display: block; width: 51px; height: 31px; border: 0; border-radius: 999px; background: var(--track); }
  input[type=checkbox].switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border: 0; border-radius: 50%;
    background: #fff; box-shadow: 0 2px 5px rgb(0 0 0 / .3); transform: none; transition: transform var(--t-state) var(--ease-out), background var(--t-state) var(--ease-out); }
  input[type=checkbox].switch:checked { background: var(--fg); }
  input[type=checkbox].switch:checked::after { transform: translateX(20px); background: var(--bg); }
  input[type=checkbox]:disabled { opacity: .45; cursor: default; }
  input[type=checkbox]:focus-visible { outline: 2px solid var(--fg); outline-offset: 3px; }
  @media (prefers-reduced-motion: reduce) { input[type=checkbox]::after, input[type=checkbox].switch::after { transition: none; } }
`;

/** A "Try again" button removes itself, so focus moves to the sheet's first control: the body would lose Escape. */
export const retryFocus = (e: Event) =>
  (e.currentTarget as Element).closest(".panel")?.querySelector<HTMLElement>("button:not([data-retry]):not(:disabled)")?.focus();

/** Cover art, the play button and sliders, used by several views. */
export const parts = css`
  .art { position: relative; overflow: hidden; flex: none; background: rgb(var(--art)); border-radius: var(--r-art-sm);
    display: grid; place-items: center; color: rgb(255 255 255 / .7); }
  .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  /* Covers appear whole: a half-downloaded image never paints, it fades in once loaded. */
  .art img[data-fade]:not([data-ready]) { opacity: 0; }
  .art img[data-ready] { opacity: 1; transition: opacity var(--t-state) var(--ease-out); }
  .art::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
    box-shadow: inset 0 0 0 .5px rgb(255 255 255 / .14); }
  .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .badge { font: 600 11px/1 var(--font-body, inherit); letter-spacing: .04em; padding: 4px 7px; border-radius: 5px;
    color: var(--fg-2); box-shadow: inset 0 0 0 1px var(--track); white-space: nowrap; }
  .live { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--fg-2); }
  .live::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .play { position: relative; border-radius: 50%; background: var(--fg); color: var(--bg); }
  .play > span { position: absolute; display: grid; transition: opacity var(--t-press) var(--ease-out), transform var(--t-state) var(--ease-out); }
  .play > span[data-off] { opacity: 0; transform: scale(.8); }
  input[type=range] { -webkit-appearance: none; appearance: none; background: transparent; margin: 0; width: 100%;
    height: 32px; cursor: pointer; --pct: 0%; touch-action: pan-y; }
  input[type=range]::-webkit-slider-runnable-track { height: 5px; border-radius: 3px;
    background: linear-gradient(var(--fg), var(--fg)) 0 / var(--pct) 100% no-repeat, var(--track); }
  input[type=range]::-moz-range-track { height: 5px; border-radius: 3px; background: var(--track); }
  input[type=range]::-moz-range-progress { height: 5px; border-radius: 3px; background: var(--fg); }
  input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -5.5px;
    border-radius: 50%; background: var(--fg); box-shadow: 0 2px 6px rgb(0 0 0 / .35); }
  input[type=range]::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%; background: var(--fg); }
  .sheet { position: fixed; inset: 0; z-index: 40; pointer-events: none; }
  .sheet .scrim { position: absolute; inset: 0; background: var(--scrim); opacity: 0;
    transition: opacity var(--t-sheet-out) var(--ease-in); }
  /* A closed panel is hidden, not just parked below the edge: its glass edge and shadow would otherwise show along the bottom of
     every screen, and every closed sheet would keep its backdrop blur alive. Visibility flips after the exit has played. */
  .sheet .panel { position: absolute; left: var(--sa-l); right: var(--sa-r); bottom: 0; transform: translateY(100%); visibility: hidden;
    transition: transform var(--t-sheet-out) var(--ease-in), visibility 0s linear var(--t-sheet-out); }
  /* A sheet's title row: a filled Close (or the sheet's own action), and a plain Cancel where something else is the action. */
  :where(.sheet) .head { display: flex; justify-content: space-between; align-items: center; gap: var(--s2); flex: none; }
  :where(.sheet) .head .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
  :where(.sheet) .head .cancel { padding: 0 var(--s3); border-radius: 999px; font-size: 17px; }
  /* With a .scroll body the title row stays put and only the body scrolls, so the way out is never scrolled off a short screen. */
  .sheet .panel:has(> .scroll) { display: flex; flex-direction: column; overflow: hidden; }
  .sheet .panel:has(> .scroll) > :not(.scroll) { flex-shrink: 0; }
  .sheet .panel > .scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .sheet .scroll :focus-visible { outline-offset: -2px; }
  /* One voice for sheet titles. */
  :where(.sheet) .head h2, :where(.sheet) > .panel > h2 { font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
  /* Fallback for sheets without their own scroller; :where keeps it at (0,1,0) so a view's own .panel rule wins. */
  :where(.sheet) .panel { max-height: calc(var(--card-h, 100dvh) - var(--sa-t) - 24px); overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
  .sheet[open] { pointer-events: auto; }
  .sheet[open] .scrim { opacity: 1; transition: opacity var(--t-sheet) var(--ease-out); }
  .sheet[open] .panel { transform: none; visibility: visible; transition: transform var(--t-sheet) var(--ease-out), visibility 0s; }
  /* Room for a floating dialog (iPad, desktop, a Duo open): a centred card with a readable width instead of a strip across the screen. */
  @media (min-width: 700px) and (min-height: 560px) {
    .sheet .panel { left: var(--sa-l); right: var(--sa-r); margin-inline: auto; bottom: calc(var(--sa-b) + var(--s5));
      width: min(640px, calc(100% - var(--sa-l) - var(--sa-r) - 2 * var(--s5))); border-radius: var(--r-sheet);
      transform: translateY(calc(100% + var(--s7))); }
    :where(.sheet) .panel { max-height: calc(var(--card-h, 100dvh) - var(--sa-t) - var(--sa-b) - 2 * var(--s5)); }
    .sheet[open] .panel { transform: none; }
  }
  /* Two screens side by side: a sheet sits on the right screen, never across the hinge. */
  @media (horizontal-viewport-segments: 2) {
    .sheet .panel { left: calc(env(viewport-segment-left 1 0, 50vw) + var(--s4)); right: calc(var(--sa-r) + var(--s4)); width: auto; margin-inline: 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet .panel, .sheet[open] .panel { transform: none; opacity: 0; transition: opacity var(--t-sheet) linear, visibility 0s linear var(--t-sheet); }
    .sheet[open] .panel { opacity: 1; transition: opacity var(--t-sheet) linear, visibility 0s; }
    .play > span { transition: opacity var(--t-press) linear; transform: none !important; }
  }
`;
