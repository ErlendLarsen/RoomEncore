import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import { sleepLeftMin } from "../progress";
import { parts, shared } from "../shared";

const CHOICES = [15, 30, 45, 60, 90];

/** Pick how long until the group stops playing. */
@customElement("re-sleep-sheet")
export class SleepSheet extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .head { margin-bottom: var(--s2); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s1); }
    li button { width: 100%; min-height: 48px; padding: 0 var(--s2); border-radius: var(--r-tile); text-align: left; font-size: 15px; }
    li button[aria-pressed=true] { background: rgb(var(--art) / .3); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private pick(minutes: number | null) {
    if (this.group) this.actions?.setSleepTimer(this.group.id, minutes);
    this.close();
  }

  render() {
    const left = this.group ? sleepLeftMin(this.group, Date.now() / 1000) : null;
    const item = (label: string, minutes: number | null) => html`<li>
      <button aria-pressed=${(minutes === null ? left === null : left === minutes) ? "true" : "false"}
        @click=${() => this.pick(minutes)}>${label}</button></li>`;
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Sleep timer"
        @keydown=${(e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } }}>
        <div class="grip"></div>
        <div class="head"><h2>Sleep timer</h2><button class="close" data-close @click=${this.close}>Close</button></div>
        <div class="scroll"><ul>${item("Off", null)}${CHOICES.map((m) => item(`${m} min`, m))}</ul></div>
      </div>
    </div>`;
  }
}
