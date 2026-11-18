import { css } from "lit";

/** Pieces every view uses: glass layer, icon sizing, focus ring, press feedback. */
export const shared = css`
  :host { color: var(--fg); font-family: var(--font); }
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
  .muted { color: var(--fg-2); }
`;
