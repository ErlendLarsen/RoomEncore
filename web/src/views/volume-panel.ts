import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, Room, RoomEq } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./volume";
import "./eq-controls";
import type { EqChange } from "./eq-controls";

/** Group volume, then each room in the group with mute and its own slider. */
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
    details { grid-column: 1 / 4; padding-left: 52px; }
    summary { min-height: 32px; display: flex; align-items: center; font-size: 13px; cursor: pointer; color: var(--fg-2); }
    .eq { display: grid; gap: var(--s2); padding: var(--s1) 0 var(--s2); }
    .reset { justify-self: start; padding: 0 var(--s3); min-height: 32px; border-radius: 999px; background: var(--track); font-size: 13px; }
  `];

  @property({ attribute: false }) group!: Group;
  @property({ attribute: false }) rooms: Room[] = [];
  @property({ attribute: false }) actions: Actions | null = null;

  render() {
    const g = this.group;
    const many = this.rooms.length > 1;
    return html`
      ${many ? html`<div class="row">
        <span>${icon("volume")}</span>
        <span class="name">Group</span>
        <re-volume .value=${g.volume} label="Group volume for ${g.name}"
            @volume=${(e: CustomEvent<number>) => this.actions?.setGroupVolume(g.id, e.detail)}></re-volume>
        <span class="n num">${g.volume}</span></div>` : ""}
      ${this.rooms.map((r) => html`
        <div class="row">
          <button aria-label="Mute ${r.name}" aria-pressed=${r.muted ? "true" : "false"}
            @click=${() => this.actions?.toggleMute(r.id)}>${icon(r.muted ? "volumeOff" : "volume")}</button>
          ${many ? html`<span class="name muted">${r.name}</span>` : ""}
          <re-volume .value=${r.volume} label="Volume for ${r.name}"
              @volume=${(e: CustomEvent<number>) => this.actions?.setRoomVolume(r.id, e.detail)}></re-volume>
          <span class="n num">${r.volume}</span>
          ${r.eq_supported ? this.eq(r) : ""}
        </div>`)}`;
  }

  private eq(r: Room) {
    return html`<details>
      <summary data-eq-toggle aria-label="EQ for ${r.name}">EQ</summary>
      <div class="eq">
        <re-eq-controls .bass=${r.bass} .treble=${r.treble} .loudness=${r.loudness} label=${r.name}
          .sub_gain=${r.sub_gain ?? null} .surround_tv=${r.surround_tv ?? null} .surround_music=${r.surround_music ?? null}
          @eq=${(e: CustomEvent<EqChange>) => this.actions?.setRoomEq(r.id, e.detail)}></re-eq-controls>
        <button class="reset" data-eq-reset aria-label="Reset EQ for ${r.name}"
          @click=${() => this.actions?.setRoomEq(r.id, resetEq(r))}>Reset</button>
      </div></details>`;
  }
}

/** Flat EQ: bass and treble 0, loudness on, and any sub or surround level the room has back to 0. */
function resetEq(r: Room): RoomEq {
  const eq: RoomEq = { bass: 0, treble: 0, loudness: true };
  if (r.sub_gain != null) eq.sub_gain = 0;
  if (r.surround_tv != null) eq.surround_tv = 0;
  if (r.surround_music != null) eq.surround_music = 0;
  return eq;
}
