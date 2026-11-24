import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { parts, shared } from "../shared";
import { pct } from "./bits";

export interface EqChange { bass?: number; treble?: number; loudness?: boolean }

/** Bass and treble sliders plus a loudness switch. Fires `eq` with the one value that changed, on release. */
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
  /** Names the controls for assistive tech, e.g. a room name. */
  @property() label = "";

  private fire(change: EqChange) {
    this.dispatchEvent(new CustomEvent<EqChange>("eq", { detail: change, bubbles: true, composed: true }));
  }

  private slider(key: "bass" | "treble", title: string) {
    const v = this[key];
    const suffix = this.label ? ` for ${this.label}` : "";
    return html`<div class="line"><span class="muted">${title}</span>
      <input type="range" min="-10" max="10" step="1" data-eq=${key} .value=${String(v)} style=${pct(v + 10, 20)}
        aria-label="${title}${suffix}"
        @input=${(e: Event) => { this[key] = Number((e.target as HTMLInputElement).value); }}
        @change=${(e: Event) => this.fire({ [key]: Number((e.target as HTMLInputElement).value) })} />
      <span class="n num">${v}</span></div>`;
  }

  render() {
    return html`${this.slider("bass", "Bass")}${this.slider("treble", "Treble")}
      <label class="loud"><span class="muted">Loudness</span>
        <input type="checkbox" role="switch" data-eq="loudness" .checked=${this.loudness}
          aria-label="Loudness${this.label ? ` for ${this.label}` : ""}"
          @change=${(e: Event) => this.fire({ loudness: (e.target as HTMLInputElement).checked })} /></label>`;
  }
}
