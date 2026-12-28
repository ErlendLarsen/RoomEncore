import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { cover, shownTrack } from "./bits";

/** Sheet listing every group. One tap selects it. */
@customElement("re-speaker-switcher")
export class SpeakerSwitcher extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4));
      max-height: calc(var(--card-h, 100dvh) * .8); overflow: auto; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    h2 { margin: 0; flex: 1; font-size: 17px; font-weight: 500; }
    .head { min-height: 52px; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s1); }
    li button { width: 100%; justify-content: flex-start; gap: var(--s3); padding: var(--s2); border-radius: var(--r-tile); text-align: left; }
    li button[aria-current=true] { background: rgb(var(--art) / .35); }
    .art { width: 44px; height: 44px; --icon: 18px; }
    .t { flex: 1; min-width: 0; }
    .t b { display: block; font-weight: 500; }
    .t span { font-size: 13px; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .on { --icon: 18px; color: var(--fg); }
    .grp { padding: 0 var(--s3); border-radius: 999px; background: var(--track); font-size: 13px; --icon: 16px; }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  /** Switch only: hide "Group speakers" (the dashboard cards). */
  @property({ type: Boolean }) noGroup = false;
  @property({ attribute: false }) groups: Group[] = [];
  @property({ attribute: false }) selected: string | null = null;

  private emit(type: string, detail?: string) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${() => this.emit("close")}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Choose speaker"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.emit("close")}>
        <div class="grip"></div>
        <div class="head"><h2>Speakers</h2>
          ${this.noGroup || this.groups.flatMap((g) => g.member_ids).length < 2 ? nothing : html`<button class="grp" @click=${() => this.emit("group")}>${icon("link")}Group speakers</button>`}
          <button class="close" data-close @click=${() => this.emit("close")}>Close</button></div>
        <div class="scroll"><ul>${this.groups.map((g) => { const t = shownTrack(g, g.track); return html`<li><button aria-current=${g.id === this.selected ? "true" : "false"}
            @click=${() => this.emit("select", g.id)}>
          ${cover(t)}
          <div class="t"><b>${g.name}</b><span class="muted">${t ? `${t.title}${t.artist ? ` · ${t.artist}` : ""}` : "Idle"}</span></div>
          ${g.playback === "playing" ? html`<span class="on" aria-label="Playing">${icon("volume")}</span>` : ""}
        </button></li>`; })}</ul></div>
      </div>
    </div>`;
  }
}
