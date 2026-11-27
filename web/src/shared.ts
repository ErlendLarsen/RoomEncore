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
`;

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
  .sheet .panel { position: absolute; left: var(--sa-l); right: var(--sa-r); bottom: 0; transform: translateY(100%);
    transition: transform var(--t-sheet-out) var(--ease-in); }
  /* Fallback for sheets without their own scroller; :where keeps it at (0,1,0) so a view's own .panel rule wins. */
  :where(.sheet) .panel { max-height: calc(100dvh - var(--sa-t) - 24px); overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
  .sheet[open] { pointer-events: auto; }
  .sheet[open] .scrim { opacity: 1; transition: opacity var(--t-sheet) var(--ease-out); }
  .sheet[open] .panel { transform: none; transition: transform var(--t-sheet) var(--ease-out); }
  @media (prefers-reduced-motion: reduce) {
    .sheet .panel, .sheet[open] .panel { transform: none; opacity: 0; transition: opacity var(--t-sheet) linear; }
    .sheet[open] .panel { opacity: 1; }
    .play > span { transition: opacity var(--t-press) linear; transform: none !important; }
  }
`;
