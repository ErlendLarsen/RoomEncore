import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, Room } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./volume";

/** Group volume, then each room in the group with mute and its own slider. */
@customElement("re-volume-panel")
export class VolumePanel extends LitElement {
  static styles = [shared, parts, css`
    :host { display: grid; gap: var(--s1); }
    .row { display: grid; grid-template-columns: 44px 1fr 28px; align-items: center; gap: var(--s2); }
    .name { grid-column: 2 / 4; font-size: 13px; margin-bottom: -10px; }
    .n { font-size: 11px; text-align: right; }
    re-volume { height: 28px; border-radius: 14px; background: var(--track); --fill: var(--fg); }
    button { --icon: 20px; }
    button[aria-pressed=true] { color: var(--danger); }
  `];

  @property({ attribute: false }) group!: Group;
  @property({ attribute: false }) rooms: Room[] = [];
  @property({ attribute: false }) actions: Actions | null = null;

  render() {
    const g = this.group;
    const many = this.rooms.length > 1;
    return html`
      ${many ? html`<div class="row">
        <span style="display:grid;place-items:center">${icon("volume")}</span>
        <re-volume .value=${g.volume} label="Volume for ${g.name}"
          @volume=${(e: CustomEvent<number>) => this.actions?.setGroupVolume(g.id, e.detail)}></re-volume>
        <span class="n mono">${g.volume}</span></div>` : ""}
      ${this.rooms.map((r) => html`
        ${many ? html`<div class="row"><span class="name muted">${r.name}</span></div>` : ""}
        <div class="row">
          <button aria-label="Mute ${r.name}" aria-pressed=${r.muted ? "true" : "false"}
            @click=${() => this.actions?.toggleMute(r.id)}>${icon(r.muted ? "volumeOff" : "volume")}</button>
          <re-volume .value=${r.volume} label="Volume for ${r.name}"
            @volume=${(e: CustomEvent<number>) => this.actions?.setRoomVolume(r.id, e.detail)}></re-volume>
          <span class="n mono">${r.volume}</span>
        </div>`)}`;
  }
}
