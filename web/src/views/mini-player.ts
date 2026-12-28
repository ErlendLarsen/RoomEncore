import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { cover, coverKeeper, isTv, noQueue, playButton, shownTrack } from "./bits";
import "./volume";

/** Floating player above the tabs. Tap to open now playing. */
@customElement("re-mini-player")
export class MiniPlayer extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; container-type: inline-size; }
    /* A narrow bar (one screen of a dual-screen phone): the volume bar goes, the transport keeps its room. */
    @container (max-width: 620px) { :host([bar]) .vol, :host([bar]) .n { display: none; } :host([bar]) .t { min-width: 0; } }
    .bar { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); padding: var(--s3); border-radius: 18px; width: 100%; box-sizing: border-box; }
    :host([house]) .bar { background: rgb(26 31 43 / .92); -webkit-backdrop-filter: none; backdrop-filter: none; }
    :host(:not([house]):not([bar])) .bar { border-radius: 999px; padding: var(--s2) var(--s3); }
    :host(:not([house]):not([bar])) [data-prev], :host(:not([house]):not([bar])) [data-queue] { display: none; }
    :host(:not([house]):not([bar])) .row2 { display: none; }
    :host([bar]) .bar { display: flex; align-items: center; gap: var(--s3); border-radius: 16px; }
    :host([bar]) .row { display: contents; }
    :host([bar]) .open { flex: 1 1 0; }
    :host([bar]) .vol { flex: 0 1 96px; min-width: 48px; }
    :host([bar]) .t { min-width: 6em; }
    /* Sharing its row with the tabs: title, play, next and queue are what fits. */
    @container (max-width: 420px) { :host([bar]) [data-prev], :host([bar]) .row2 { display: none; } }
    @media (max-width: 1023px) { :host([bar]) .n { display: none; } }
    /* A narrow dashboard column: the title needs the room more than the cover does. */
    @container (max-width: 270px) { :host(:not([house]):not([bar])) .art { display: none; } }
    .row { display: flex; align-items: center; gap: var(--s3); }
    .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--s3); text-align: left; justify-content: flex-start; }
    .art { width: 44px; height: 44px; flex: none; --icon: 18px; }
    .t { flex: 1; min-width: 0; font-size: 13px; }
    .t b { display: block; font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .t span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
    .ctl { width: 44px; height: 44px; display: grid; place-items: center; flex: none; --icon: 22px; }
    .spk { height: 28px; padding: 0 var(--s2); border-radius: 14px; display: inline-flex; align-items: center; gap: 6px; flex: none;
      background: var(--track); font-size: 13px; --icon: 16px; }
    .vol { flex: 1; height: 44px; border-radius: 22px; background: var(--track); --fill: var(--fg-2); }
    .vol[line] { background: none; }
    .n { min-width: 2.5ch; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
  `];

  @property({ type: Boolean, reflect: true }) house = false;
  /** Split/wide look: one row with every control. Without it (and without `house`) the phone pill shows art, title, play and next only. */
  @property({ type: Boolean, reflect: true }) bar = false;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;

  private keep = coverKeeper();

  render() {
    const g = this.group;
    const t = shownTrack(g, g?.track);
    const under = this.keep(t?.art_url, g?.id);
    if (!g?.track || !t) return nothing;
    const send = (type: string) => () => this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));
    const q = send("queue");
    return html`<div class="bar glass">
      <div class="row">
        <button class="open" aria-label="Open now playing: ${t.title}"
          @click=${() => this.dispatchEvent(new CustomEvent("expand", { bubbles: true, composed: true }))}>
          ${cover(t, "", isTv(g) ? "tv" : "music", under)}
          <span class="t"><b>${t.title}</b><span class="muted">${t.artist ?? g.name}</span></span>
        </button>
        ${noQueue(g) ? nothing : html`<button class="ctl" data-prev aria-label="Previous" @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>`}
        ${playButton(g, () => this.actions?.togglePlay(g.id), 40)}
        ${noQueue(g) ? nothing : html`<button class="ctl" aria-label="Next" @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>`}
        <button class="ctl" data-queue aria-label="Queue" @click=${q}>${icon("queue")}</button>
      </div>
      <div class="row row2">
        <button class="spk" aria-label="Speakers" @click=${send("group")}>${icon("speaker")}${g.member_ids.length > 1 ? g.member_ids.length : nothing}</button>
        <re-volume class="vol" ?line=${this.bar} .value=${g.volume} label="Volume for ${g.name}"
          @volume=${(e: CustomEvent<number>) => this.actions?.setGroupVolume(g.id, e.detail)}></re-volume>
        <span class="n muted">${g.volume}</span>
      </div>
    </div>`;
  }
}
