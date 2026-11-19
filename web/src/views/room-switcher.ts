import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { cover } from "./bits";

/** Sheet listing every group. One tap selects it. */
@customElement("re-room-switcher")
export class RoomSwitcher extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(env(safe-area-inset-bottom) + var(--s4));
      max-height: 80dvh; overflow: auto; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    h2 { margin: 0 0 var(--s2); font-size: 17px; font-weight: 500; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s1); }
    li button { width: 100%; justify-content: flex-start; gap: var(--s3); padding: var(--s2); border-radius: var(--r-tile); text-align: left; }
    li button[aria-current=true] { background: rgb(var(--art) / .35); }
    .art { width: 44px; height: 44px; --icon: 18px; }
    .t { flex: 1; min-width: 0; }
    .t b { display: block; font-weight: 500; }
    .t span { font-size: 13px; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .on { --icon: 18px; color: var(--fg); }
    .grp { padding: 0 var(--s3); border-radius: 999px; background: var(--track); font-size: 13px; --icon: 16px; margin-bottom: var(--s2); }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) groups: Group[] = [];
  @property({ attribute: false }) selected: string | null = null;

  private emit(type: string, detail?: string) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${() => this.emit("close")}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Choose room"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.emit("close")}>
        <div class="grip"></div>
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h2 style="margin:0">Rooms</h2>
          <button class="grp" @click=${() => this.emit("group")}>${icon("link")}Group rooms</button></div>
        <ul>${this.groups.map((g) => html`<li><button aria-current=${g.id === this.selected ? "true" : "false"}
            @click=${() => this.emit("select", g.id)}>
          ${cover(g.track)}
          <div class="t"><b>${g.name}</b><span class="muted">${g.track ? `${g.track.title}${g.track.artist ? ` · ${g.track.artist}` : ""}` : "Idle"}</span></div>
          ${g.playback === "playing" ? html`<span class="on" aria-label="Playing">${icon("volume")}</span>` : ""}
        </button></li>`)}</ul>
      </div>
    </div>`;
  }
}
