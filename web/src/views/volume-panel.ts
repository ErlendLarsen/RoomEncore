import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, Speaker } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./volume";

/** Group volume, then each speaker in the group with mute and its own slider. */
@customElement("re-volume-panel")
export class VolumePanel extends LitElement {
  static styles = [shared, parts, css`
    :host { display: grid; gap: var(--s1); }
    .row { display: grid; grid-template-columns: 44px 1fr 28px; align-items: center; column-gap: var(--s2); }
    .row > :first-child { grid-row: 2; display: grid; place-items: center; }
    .name { grid-column: 2 / 4; grid-row: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .n { grid-row: 2; font-size: 13px; text-align: right; }
    re-volume { grid-row: 2; height: 28px; border-radius: 14px; background: var(--track); --fill: var(--fg); }
    button { --icon: 20px; }
    button[aria-pressed=true] { color: var(--danger); }
  `];

  @property({ attribute: false }) group!: Group;
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) actions: Actions | null = null;

  /** One part of the panel, so now playing can fit the group slider and scroll the speakers. Unset shows both. */
  @property({ reflect: true }) show?: "group" | "speakers";

  render() {
    const g = this.group;
    const many = this.speakers.length > 1;
    return html`
      ${many && this.show !== "speakers" ? html`<div class="row">
        <span>${icon("volume")}</span>
        <span class="name">Group</span>
        <re-volume .value=${g.volume} label="Group volume for ${g.name}"
            @volume=${(e: CustomEvent<number>) => this.actions?.setGroupVolume(g.id, e.detail)}></re-volume>
        <span class="n num">${g.volume}</span></div>` : ""}
      ${(this.show === "group" ? [] : this.speakers).map((r) => html`
        <div class="row">
          <button aria-label="Mute ${r.name}" aria-pressed=${r.muted ? "true" : "false"}
            @click=${() => this.actions?.toggleMute(r.id)}>${icon(r.muted ? "volumeOff" : "volume")}</button>
          ${many ? html`<span class="name muted">${r.name}</span>` : ""}
          <re-volume .value=${r.volume} label="Volume for ${r.name}"
              @volume=${(e: CustomEvent<number>) => this.actions?.setSpeakerVolume(r.id, e.detail)}></re-volume>
          <span class="n num">${r.volume}</span>
        </div>`)}`;
  }
}
