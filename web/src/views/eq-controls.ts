import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { parts, shared } from "../shared";
import type { SpeakerEq } from "@roomencore/client";
import { pct } from "./bits";

export type EqChange = SpeakerEq;
type Level = "bass" | "treble" | "sub_gain" | "surround_tv" | "surround_music";

/** Bass and treble sliders plus a loudness switch, and sub and surround sliders when the speaker has them (a value
 *  that isn't null). Fires `eq` with the one value that changed, on release. */
@customElement("re-eq-controls")
export class EqControls extends LitElement {
  static styles = [shared, parts, css`
    :host { display: grid; gap: var(--s2); }
    .line { display: grid; grid-template-columns: 64px 1fr 28px; align-items: center; column-gap: var(--s3); font-size: 13px; }
    .n { text-align: right; }
    .loud { display: flex; align-items: center; justify-content: space-between; font-size: 13px; min-height: 32px; }
    .loud input { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
  `];

  @property({ type: Number }) bass = 0;
  @property({ type: Number }) treble = 0;
  @property({ type: Boolean }) loudness = true;
  /** -15..15, or null when the speaker has no sub / no surrounds: the slider is then left out. */
  @property({ attribute: false }) sub_gain: number | null = null;
  @property({ attribute: false }) surround_tv: number | null = null;
  @property({ attribute: false }) surround_music: number | null = null;
  /** Names the controls for assistive tech, e.g. a speaker name. */
  @property() label = "";

  private fire(change: EqChange) {
    this.dispatchEvent(new CustomEvent<EqChange>("eq", { detail: change, bubbles: true, composed: true }));
  }

  private slider(key: Level, title: string, range = 10) {
    const v = this[key];
    if (v == null) return "";
    const suffix = this.label ? ` for ${this.label}` : "";
    return html`<div class="line"><span class="muted">${title}</span>
      <input type="range" min=${-range} max=${range} step="1" data-eq=${key} .value=${String(v)}
        style=${pct(v + range, 2 * range)}
        aria-label="${title}${suffix}"
        @input=${(e: Event) => { this[key] = Number((e.target as HTMLInputElement).value); }}
        @change=${(e: Event) => this.fire({ [key]: Number((e.target as HTMLInputElement).value) })} />
      <span class="n num">${v}</span></div>`;
  }

  render() {
    return html`${this.slider("bass", "Bass")}${this.slider("treble", "Treble")}
      <label class="loud"><span class="muted">Loudness</span>
        <input type="checkbox" class="switch" role="switch" data-eq="loudness" .checked=${this.loudness}
          aria-label="Loudness${this.label ? ` for ${this.label}` : ""}"
          @change=${(e: Event) => this.fire({ loudness: (e.target as HTMLInputElement).checked })} /></label>
      ${this.slider("sub_gain", "Sub", 15)}${this.slider("surround_tv", "Surround TV", 15)}
      ${this.slider("surround_music", "Surround music", 15)}`;
  }
}
