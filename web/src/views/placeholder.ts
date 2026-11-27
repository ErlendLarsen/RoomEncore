import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { shared } from "../shared";
import type { SheetName } from "../destinations";

/** A destination that is not built yet: a line of text and rows that open existing sheets. Plan 06 replaces it. */
@customElement("re-placeholder")
export class Placeholder extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    p { color: var(--fg-2); margin: 0 0 var(--s4); }
    .rows { display: flex; flex-direction: column; gap: var(--s2); }
    .row { justify-content: flex-start; width: 100%; padding: var(--s3) var(--s4); border-radius: 14px;
      background: rgb(255 255 255 / .06); text-align: left; }
  `];
  @property() heading = "";
  @property() text = "";
  @property({ attribute: false }) links: { label: string; sheet: SheetName }[] = [];

  render() {
    return html`<p>${this.text}</p><div class="rows">${this.links.map((l) => html`
      <button class="row" @click=${() => this.dispatchEvent(new CustomEvent<SheetName>("open-sheet", { detail: l.sheet, bubbles: true, composed: true }))}>${l.label}</button>`)}</div>`;
  }
}
