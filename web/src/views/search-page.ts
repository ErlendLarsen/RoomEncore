import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import type { SearchModel } from "../search-model";
import { shared } from "../shared";
import "./search-view";

/** Search as a full-screen page: a Back bar over `re-search`. Fires `back`; `toast`, `open`, `more` and
 *  `link-service` bubble up from `re-search`. */
@customElement("re-search-page")
export class SearchPage extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    .bar { display: flex; align-items: center; margin: 0 0 var(--s3); }
    .back { justify-content: flex-start; gap: var(--s1); padding: 0 var(--s2) 0 0; font-size: 17px; color: var(--fg); --icon: 24px; }
  `];

  @property({ attribute: false }) model: SearchModel | null = null;
  @property({ type: Number }) rev = 0;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;

  private back() { this.dispatchEvent(new CustomEvent("back")); }

  render() {
    return html`<div class="bar"><button class="back" aria-label="Back" @click=${() => this.back()}>${icon("chevronLeft")}Back</button></div>
      <re-search .model=${this.model} .rev=${this.rev} .group=${this.group} .actions=${this.actions}
        @keydown=${(e: KeyboardEvent) => { if (e.key === "Escape") this.back(); }}></re-search>`;
  }
}
