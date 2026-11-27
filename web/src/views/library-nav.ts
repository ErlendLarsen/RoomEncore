import { css, html, nothing, type TemplateResult } from "lit";

export interface NavItem { id: string; label: string }

/** Move to the tab a key asks for (wrapping), or null for keys that do nothing. */
function target(key: string, i: number, n: number): number | null {
  if (key === "ArrowRight") return (i + 1) % n;
  if (key === "ArrowLeft") return (i - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

function onKeys(e: KeyboardEvent, items: NavItem[], pick: (id: string) => void) {
  const list = e.currentTarget as HTMLElement;
  const btns = [...list.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  const to = target(e.key, btns.findIndex((b) => b.getAttribute("aria-selected") === "true"), items.length);
  if (to === null || !items.length) return;
  e.preventDefault();
  pick(items[to]!.id);
  btns[to]?.focus();
}

/** Source tabs (underline style, as the shell's tabs); `trailing` sits at the right end, outside the tablist. */
export function sourceTabs(items: NavItem[], active: string, pick: (id: string) => void, trailing?: TemplateResult): TemplateResult {
  return html`<div class="bar">
    ${items.length ? html`<div class="stabs" role="tablist" aria-label="Source" @keydown=${(e: KeyboardEvent) => onKeys(e, items, pick)}>
      ${items.map((it) => html`<button role="tab" aria-selected=${it.id === active ? "true" : "false"} tabindex=${it.id === active ? "0" : "-1"}
        data-id=${it.id} @click=${() => pick(it.id)}>${it.label}</button>`)}
    </div>` : nothing}
    ${trailing ?? nothing}
  </div>`;
}

/** Filter chips: pill 32px drawn inside a 44px hit area. */
export function kindChips(items: NavItem[], active: string, pick: (id: string) => void): TemplateResult | typeof nothing {
  if (!items.length) return nothing;
  return html`<div class="chips" role="group" aria-label="Library">
    ${items.map((it) => html`<button class="chip" aria-pressed=${it.id === active ? "true" : "false"} data-id=${it.id}
      @click=${() => pick(it.id)}><span class="pill">${it.label}</span></button>`)}
  </div>`;
}

export const navStyles = css`
  .bar { display: flex; align-items: center; gap: var(--s2); }
  .stabs { flex: 1; min-width: 0; display: flex; gap: var(--s4); overflow-x: auto; scrollbar-width: none; }
  .stabs::-webkit-scrollbar, .chips::-webkit-scrollbar { display: none; }
  .stabs button { flex: none; min-height: 44px; min-width: 44px; justify-content: center; padding: 0 var(--s1); font-size: 15px; font-weight: 500; white-space: nowrap;
    color: var(--fg-2); border-bottom: 2px solid transparent; border-radius: 0; }
  .stabs button[aria-selected=true] { color: var(--fg); border-bottom-color: var(--fg); }
  .bar > .services { flex: none; width: 44px; min-height: 44px; justify-content: center; --icon: 20px; }
  .chips { display: flex; gap: var(--s1); overflow-x: auto; scrollbar-width: none; margin: var(--s2) 0 var(--s3); }
  .chip { flex: none; min-height: 44px; display: flex; align-items: center; }
  .pill { display: flex; align-items: center; height: 32px; padding: 0 var(--s4); border-radius: 999px; background: var(--track);
    font-size: 15px; font-weight: 500; white-space: nowrap; }
  .chip[aria-pressed=true] .pill { background: var(--fg); color: var(--bg); }
`;
