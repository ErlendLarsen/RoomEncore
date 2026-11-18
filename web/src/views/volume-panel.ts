import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, Room } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { pct } from "./bits";

const value = (e: Event) => Number((e.target as HTMLInputElement).value);

/** Group volume, then each room in the group with mute and its own slider. */
@customElement("re-volume-panel")
export class VolumePanel extends LitElement {
  static styles = [shared, parts, css`
    :host { display: grid; gap: var(--s1); }
    .row { display: grid; grid-template-columns: 44px 1fr 28px; align-items: center; gap: var(--s2); }
    .name { grid-column: 2 / 4; font-size: 13px; margin-bottom: -10px; }
    .n { font-size: 11px; text-align: right; }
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
        <input type="range" min="0" max="100" .value=${String(g.volume)} style=${pct(g.volume, 100)}
          aria-label="Volume for ${g.name}" @input=${(e: Event) => this.actions?.setGroupVolume(g.id, value(e))} />
        <span class="n mono">${g.volume}</span></div>` : ""}
      ${this.rooms.map((r) => html`
        ${many ? html`<div class="row"><span class="name muted">${r.name}</span></div>` : ""}
        <div class="row">
          <button aria-label="Mute ${r.name}" aria-pressed=${r.muted ? "true" : "false"}
            @click=${() => this.actions?.toggleMute(r.id)}>${icon(r.muted ? "volumeOff" : "volume")}</button>
          <input type="range" min="0" max="100" .value=${String(r.volume)} style=${pct(r.volume, 100)}
            aria-label="Volume for ${r.name}" @input=${(e: Event) => this.actions?.setRoomVolume(r.id, value(e))} />
          <span class="n mono">${r.volume}</span>
        </div>`)}`;
  }
}
