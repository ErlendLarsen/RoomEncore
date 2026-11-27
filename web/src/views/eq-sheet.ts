import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Speaker, SpeakerEq } from "@roomencore/client";
import type { Actions } from "../actions";
import { parts, shared } from "../shared";
import "./eq-controls";
import type { EqChange } from "./eq-controls";

/** Flat EQ: bass and treble 0, loudness on, and any sub or surround level the speaker has back to 0. */
function resetEq(r: Speaker): SpeakerEq {
  const eq: SpeakerEq = { bass: 0, treble: 0, loudness: true };
  if (r.sub_gain != null) eq.sub_gain = 0;
  if (r.surround_tv != null) eq.surround_tv = 0;
  if (r.surround_music != null) eq.surround_music = 0;
  return eq;
}

/** Bass, treble and loudness for each speaker in the group that has EQ. */
@customElement("re-eq-sheet")
export class EqSheet extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4));
      max-height: 85vh; overflow-y: auto; overscroll-behavior: contain; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    h2 { margin: 0 0 var(--s2); font-size: 17px; font-weight: 500; }
    h3 { margin: 0 0 var(--s1); font-size: 13px; font-weight: 500; color: var(--fg-2); }
    section { display: grid; gap: var(--s2); padding: var(--s2) 0; }
    .reset { justify-self: start; padding: 0 var(--s3); min-height: 44px; border-radius: 999px; background: var(--track); font-size: 13px; }
    .done { width: 100%; min-height: 48px; margin-top: var(--s2); border-radius: var(--r-tile); font-size: 15px; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) actions: Pick<Actions, "setSpeakerEq"> | null = null;

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  render() {
    const speakers = this.speakers.filter((r) => r.eq_supported);
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="EQ"
        @keydown=${(e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } }}>
        <div class="grip"></div>
        <h2>EQ</h2>
        ${speakers.map((r) => html`<section>
          ${speakers.length > 1 ? html`<h3>${r.name}</h3>` : ""}
          <re-eq-controls .bass=${r.bass} .treble=${r.treble} .loudness=${r.loudness} label=${r.name}
            .sub_gain=${r.sub_gain ?? null} .surround_tv=${r.surround_tv ?? null} .surround_music=${r.surround_music ?? null}
            @eq=${(e: CustomEvent<EqChange>) => this.actions?.setSpeakerEq(r.id, e.detail)}></re-eq-controls>
          <button class="reset" data-eq-reset aria-label="Reset EQ for ${r.name}"
            @click=${() => this.actions?.setSpeakerEq(r.id, resetEq(r))}>Reset</button>
        </section>`)}
        <button class="done" data-close @click=${this.close}>Close</button>
      </div>
    </div>`;
  }
}
