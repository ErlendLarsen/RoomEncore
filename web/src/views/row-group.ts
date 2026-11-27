import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { shared } from "../shared";

/** Styles for controls in a row's trailing slot; add to the consumer's own shadow styles. */
export const rowControls = css`
  select { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
    background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
  input.switch { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
  button.act { min-height: 44px; padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500;
    background: var(--track); white-space: nowrap; }
  .seg { display: flex; flex: none; padding: 2px; margin: 0; border-radius: 10px; background: var(--track); }
  .seg button { min-height: 44px; padding: 0 var(--s4); border-radius: 8px; font-size: 15px; font-weight: 500; color: var(--fg-2);
    transition: transform var(--t-press) var(--ease-out), background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out); }
  .seg button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
`;

/** A titled glass panel holding rows (or any block, such as the Home editor). */
@customElement("re-row-group")
export class RowGroup extends LitElement {
  static styles = [shared, css`
    :host { display: block; margin: 0 0 var(--s5); }
    h3 { margin: 0 var(--s3) var(--s2); font-size: 13px; font-weight: 600; letter-spacing: .04em;
      text-transform: uppercase; color: var(--fg-2); }
    .panel { background: var(--glass); -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur);
      border-radius: var(--r-panel); box-shadow: var(--shadow-glass); overflow: hidden; }
  `];

  @property() heading = "";

  render() {
    return html`${this.heading ? html`<h3>${this.heading}</h3>` : nothing}
      <div class="panel" role="group" aria-label=${this.heading || nothing}><slot></slot></div>`;
  }
}

/** One 52px row: a label, then a value or a slotted control; `chevron` makes the row a button. */
@customElement("re-row")
export class RowView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    :host(:not(:first-child)) .row { border-top: 1px solid var(--track); }
    .row { display: flex; align-items: center; gap: var(--s3); min-height: 52px; padding: 0 var(--s3);
      box-sizing: border-box; font-size: 15px; width: 100%; text-align: left; }
    button.row { justify-content: flex-start; border-radius: 0; }
    .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .value, .chev { color: var(--fg-2); }
    .value { max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chev { font-size: 20px; }
  `];

  @property() label = "";
  @property() value = "";
  @property({ type: Boolean, reflect: true }) chevron = false;
  @property({ type: Boolean, reflect: true }) disabled = false;

  render() {
    const shown = this.value && !this.childElementCount ? html`<span class="value">${this.value}</span>` : nothing;
    const trail = html`${shown}<slot @slotchange=${() => this.requestUpdate()}></slot>`;
    if (this.chevron) {
      return html`<button class="row" ?disabled=${this.disabled}>
        <span class="label">${this.label}</span>${trail}<span class="chev" aria-hidden="true">›</span></button>`;
    }
    return html`<div class="row"><span class="label">${this.label}</span>${trail}</div>`;
  }
}
