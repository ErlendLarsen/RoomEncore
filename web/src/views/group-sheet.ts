import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Group, HouseholdState } from "@roomencore/client";
import type { Actions } from "../actions";
import { groupRequest } from "../grouping";
import { parts, shared } from "../shared";

/** Tick the speakers that should play together with the selected group, then Done. */
@customElement("re-group-sheet")
export class GroupSheet extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .acts { display: flex; gap: var(--s2); }
    .all { padding: 0 var(--s3); border-radius: 999px; background: var(--track); font-size: 13px; }
    .done { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    ul { list-style: none; margin: var(--s2) 0 0; padding: 0; display: grid; gap: var(--s1); }
    label { display: flex; align-items: center; gap: var(--s3); min-height: 48px; padding: 0 var(--s2); border-radius: var(--r-tile); cursor: pointer; }
    label:has(:checked) { background: rgb(var(--art) / .3); }
    label:has(:disabled) { opacity: .45; cursor: default; }
    input { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
    .n { flex: 1; font-size: 15px; }
    .s { font-size: 13px; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) state: HouseholdState | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @state() private ticked: string[] = [];

  willUpdate(changed: Map<string, unknown>) {
    // Start from the group as it is each time the sheet opens.
    if (changed.has("open") && this.open) this.ticked = [...(this.group?.member_ids ?? [])];
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private toggle(id: string, on: boolean) {
    this.ticked = on ? [...this.ticked, id] : this.ticked.filter((x) => x !== id);
  }

  render() {
    const s = this.state;
    const g = this.group;
    const req = s && g ? groupRequest(g, this.ticked, s) : null;
    const speakers = s ? Object.values(s.speakers).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : [];
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Group speakers"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Play together</h2>
          <div class="acts">${speakers.length > 3 ? html`<button class="all" data-all
            @click=${() => { this.ticked = [...new Set([...this.ticked, ...speakers.filter((r) => r.available).map((r) => r.id)])]; }}>Select all</button>` : nothing}
          <button class="done" ?disabled=${!req} @click=${() => { if (req) this.actions?.regroup(req); this.close(); }}>Done</button></div></div>
        <div class="scroll"><ul>${speakers.map((r) => {
          const other = s!.groups[r.group_id];
          const note = !r.available ? "offline" : r.group_id !== g?.id && other?.playback === "playing" ? `playing in ${other.name}` : "";
          return html`<li><label>
            <input type="checkbox" .checked=${this.ticked.includes(r.id)} ?disabled=${!r.available}
              @change=${(e: Event) => this.toggle(r.id, (e.target as HTMLInputElement).checked)} />
            <span class="n">${r.name}</span><span class="s muted">${note}</span>
          </label></li>`;
        })}</ul></div>
      </div>
    </div>`;
  }
}
