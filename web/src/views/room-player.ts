import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, Speaker } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { cover, isTv, outsideQueue, playButton, shownTrack } from "./bits";
import "./volume";

/** A room's player: what's on, transport and the room speaker's volume, also in a group. Fires `expand`. */
@customElement("re-room-player")
export class RoomPlayer extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; margin: var(--s2); }
    .box { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); padding: 14px; border-radius: 22px; background: var(--glass); box-shadow: var(--shadow-glass); }
    .open { display: flex; align-items: center; justify-content: flex-start; gap: 14px; min-width: 0; text-align: left; }
    .art { width: 64px; height: 64px; border-radius: 12px; --icon: 24px; }
    .tx { flex: 1; min-width: 0; }
    .tx > * { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tx b { font-size: 18px; font-weight: 600; }
    .tx small { font-size: 14px; color: var(--fg-2); }
    .tx .grp { font-size: 13px; font-weight: 600; color: var(--fg); }
    /* A narrow column: the volume takes its own row before its name and number are squeezed out. */
    .main { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--track); --icon: 18px; }
    .play { flex: none; --icon: 20px; }
    /* The slider fills the row; its icon, name and number sit on top and let the drag through. */
    .vol { position: relative; flex: 1 1 160px; min-width: 0; height: 44px; border-radius: 14px; overflow: hidden; background: var(--track); }
    .vol re-volume { position: absolute; inset: 0; --fill: var(--track); --thumb: transparent; }
    .vol .on { position: relative; display: flex; align-items: center; gap: var(--s2); height: 100%; padding: 0 var(--s3);
      pointer-events: none; font-size: 14px; --icon: 18px; }
    .vol b { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    .vol .n { font-variant-numeric: tabular-nums; color: var(--fg-2); }
  `];

  @property({ attribute: false }) group: Group | null = null;
  /** The group's members. */
  @property({ attribute: false }) speakers: Speaker[] = [];
  /** The room this player is for. */
  @property({ attribute: false }) speakerId: string | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  private slider(room: Speaker, name: string) {
    return html`<div class="vol">
      <re-volume .value=${room.volume} label="Volume for ${room.name}"
        @volume=${(e: CustomEvent<number>) => this.actions?.setSpeakerVolume(room.id, e.detail)}></re-volume>
      <span class="on">${icon("volume")}<b>${name}</b> <span class="n">${room.volume}%</span></span>
    </div>`;
  }

  render() {
    const g = this.group;
    if (!g) return nothing;
    const room = this.speakers.find((s) => s.id === this.speakerId) ?? this.speakers.find((s) => s.id === g.coordinator_id);
    const many = this.speakers.length > 1;
    const others = this.speakers.filter((s) => s !== room).map((s) => s.name).join(", ");
    const tv = isTv(g);
    const t = shownTrack(g, g.track);
    const title = tv ? "TV sound" : t?.title ?? "Nothing playing";
    const sub = tv ? t!.artist : t ? [t.artist ?? t.album, g.playback === "paused" ? "paused" : t.kind === "radio" ? "Live" : null].filter(Boolean).join(" · ") : room?.name;
    return html`<div class="box">
      <button class="open" aria-label="Open now playing: ${title}"
        @click=${() => this.dispatchEvent(new CustomEvent("expand", { bubbles: true, composed: true }))}>
        ${cover(t, "", tv ? "tv" : "music")}
        <span class="tx"><b>${title}</b><small>${sub}</small>${many ? html`<small class="grp">Grouped with ${others}</small>` : nothing}</span>
      </button>
      <div class="main">
        ${tv ? nothing : html`
          ${t && !outsideQueue(g) ? html`<button class="round" aria-label="Previous" @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>` : nothing}
          ${playButton(g, () => this.actions?.togglePlay(g.id))}
          ${t && !outsideQueue(g) ? html`<button class="round" aria-label="Next" @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>` : nothing}`}
        ${room ? this.slider(room, many ? room.name : "") : nothing}
      </div>
    </div>`;
  }
}
