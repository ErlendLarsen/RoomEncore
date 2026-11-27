import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient } from "@roomencore/client";
import { shared } from "../shared";
import "./row-group";

/** Settings › About: the server version (once the server answers) and the licence. */
@customElement("re-settings-about")
export class SettingsAbout extends LitElement {
  static styles = [shared, css`:host { display: block; }`];

  @property({ attribute: false }) api: Pick<ApiClient, "health"> | null = null;
  @state() private version = "";
  private asked: unknown = null;

  willUpdate(changed: Map<string, unknown>) {
    if (!changed.has("api") || !this.api || this.asked === this.api) return;
    this.asked = this.api;
    const api = this.api;
    Promise.resolve().then(() => api.health()).then((h) => { this.version = h.version; }, () => { /* leave Version out */ });
  }

  render() {
    return html`<re-row-group heading="About" data-group="about">
      ${this.version ? html`<re-row label="Version" value=${this.version} data-version></re-row>` : nothing}
      <re-row label="Licence" value="Apache-2.0"></re-row>
    </re-row-group>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-settings-about": SettingsAbout } }
