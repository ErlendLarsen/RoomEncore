import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import { progressAt } from "../progress";
import { parts, shared } from "../shared";
import { Ticker } from "../ticker";
import { cover, playButton } from "./bits";

/** Floating player above the tabs. Tap to open now playing. */
@customElement("re-mini-player")
export class MiniPlayer extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; }
    .bar { position: relative; display: flex; align-items: center; gap: var(--s3); padding: var(--s2);
      border-radius: var(--r-panel); width: 100%; box-sizing: border-box; text-align: left; justify-content: flex-start; }
    .art { width: 44px; height: 44px; --icon: 18px; }
    .t { flex: 1; min-width: 0; font-size: 13px; }
    .t b { display: block; font-weight: 500; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .t span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; }
    .line { position: absolute; left: var(--s4); right: var(--s4); bottom: 3px; height: 2px; border-radius: 1px; background: var(--track); }
    .line i { display: block; height: 100%; background: var(--fg); border-radius: inherit; }
  `];

  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  constructor() { super(); new Ticker(this); }

  render() {
    const g = this.group;
    if (!g?.track) return nothing;
    const pos = progressAt(g, Date.now()) ?? 0;
    const dur = g.track.duration_s ?? 0;
    return html`<button class="bar glass" aria-label="Open now playing: ${g.track.title}"
        @click=${() => this.dispatchEvent(new CustomEvent("expand", { bubbles: true, composed: true }))}>
      ${cover(g.track)}
      <div class="t"><b>${g.track.title}</b><span class="muted">${g.track.artist ?? g.name}</span></div>
      ${playButton(g, () => this.actions?.togglePlay(g.id), 40)}
      <div class="line" aria-hidden="true"><i style="width:${dur ? (100 * pos) / dur : 0}%"></i></div>
    </button>`;
  }
}
