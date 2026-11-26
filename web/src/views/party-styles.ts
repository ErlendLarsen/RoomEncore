import { css } from "lit";

export const partyStyles = css`
  .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4));
    max-height: 88dvh; overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; }
  .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
  .head { display: flex; justify-content: space-between; align-items: center; }
  h2 { margin: 0; font-size: 17px; font-weight: 500; }
  h3 { margin: var(--s4) 0 var(--s2); font-size: 13px; font-weight: 500; color: var(--fg-2); text-transform: uppercase; letter-spacing: .04em; }
  .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 44px; min-width: 0; }
  .row > span { min-width: 0; }
  select, input:not([type=checkbox]) { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
    background: var(--track); color: var(--fg); font: inherit; font-size: 16px; box-sizing: border-box; }
  input[type=number] { flex: 0 0 88px; }
  .switch { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
  .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
  .act.primary { background: var(--fg); color: var(--bg); }
  .act.danger { color: var(--danger); }
  .start { width: 100%; margin-top: var(--s3); }
  .qr { color: #000; background: #fff; border-radius: var(--r-tile); padding: var(--s2); width: min(100%, 280px);
    margin: var(--s3) auto 0; box-sizing: border-box; }
  .qr svg { display: block; width: 100%; height: auto; }
  .link { font-family: var(--font-mono); font-size: 13px; overflow-wrap: anywhere; text-align: center; margin: var(--s2) 0; }
  .btns { display: flex; flex-wrap: wrap; gap: var(--s2); justify-content: center; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s1); }
  li { display: flex; align-items: center; gap: var(--s2); min-height: 48px; min-width: 0; }
  .meta { flex: 1; min-width: 0; display: grid; }
  .t, .s { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .s { font-size: 13px; color: var(--fg-2); }
  .hint { margin: var(--s1) 0 0; font-size: 13px; }
  .err { margin: var(--s2) 0 0; font-size: 13px; color: var(--danger); }
  .empty { font-size: 15px; }
`;
