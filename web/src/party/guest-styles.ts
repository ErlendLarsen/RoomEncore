import { css } from "lit";

/** The guest page: one column, readable from 320px up. */
export const guestStyles = css`
  :host { display: block; min-height: 100dvh; box-sizing: border-box;
    padding: calc(var(--s4) + var(--sa-t)) calc(var(--s4) + var(--sa-r)) calc(var(--s5) + var(--sa-b)) calc(var(--s4) + var(--sa-l)); }
  main { width: min(100%, 520px); margin: 0 auto; display: grid; gap: var(--s4); }
  section, form { box-sizing: border-box; padding: var(--s4); display: grid; gap: var(--s3); min-width: 0; }
  h1 { margin: 0; font-size: 26px; font-weight: 500; letter-spacing: -.02em; overflow-wrap: anywhere; }
  h2 { margin: 0; font-size: 17px; font-weight: 500; }
  p { margin: 0; line-height: 1.5; }
  label { font-size: 13px; font-weight: 500; }
  input { font: 16px var(--font); color: var(--fg); background: var(--track); border: 0; border-radius: var(--r-tile);
    padding: 12px; min-height: 44px; box-sizing: border-box; width: 100%; }
  .go { background: var(--fg); color: var(--bg); border-radius: 999px; font-weight: 500; padding: 0 var(--s4); }
  .err { color: var(--danger); font-size: 13px; min-height: 1em; }
  .err:empty { display: none; }
  .now { display: flex; gap: var(--s3); align-items: center; min-width: 0; }
  .art { width: 56px; height: 56px; border-radius: var(--r-art-sm); background: rgb(var(--art)); flex: none;
    overflow: hidden; display: grid; place-items: center; color: rgb(255 255 255 / .7); }
  .art.sm { width: 40px; height: 40px; }
  .art img { width: 100%; height: 100%; object-fit: cover; }
  .meta { min-width: 0; display: grid; gap: 2px; }
  .title, .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { font-size: 13px; color: var(--fg-2); }
  .note { font-size: 13px; color: var(--fg-2); margin: var(--s2) 0 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s2); }
  li { display: flex; align-items: center; gap: var(--s3); min-width: 0; }
  li .meta { flex: 1; }
  .add { border-radius: 999px; background: var(--track); padding: 0 12px; font-size: 13px; font-weight: 500; flex: none; }
  .chip { font-size: 11px; font-weight: 500; padding: 4px 8px; border-radius: 999px; flex: none; white-space: nowrap;
    box-shadow: inset 0 0 0 1px var(--track); color: var(--fg-2); }
  .chip[data-s=queued] { color: var(--fg); background: var(--track); }
  .chip[data-s=rejected], .chip[data-s=removed] { color: var(--danger); }
  .limit { font-size: 13px; }
`;
