import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { shared } from "../shared";
import { icon } from "../icons";

const KEY = "roomencore.httpsLinkDismissed";

function dismissed(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

/** Over http, points to the https address: a browser installs the app only from there. */
@customElement("re-https-link")
export class HttpsLink extends LitElement {
  static styles = [shared, css`
    /* No box of its own, so a hidden line leaves no gap in Home's grid. */
    :host { display: contents; }
    .note { display: flex; align-items: center; gap: var(--s3); padding: 0 var(--s2) 0 var(--s4); font-size: 14px; }
    a { flex: 1; color: inherit; }
    button { --icon: 18px; flex: none; }
  `];

  @property() url: string | null = null;
  @property() protocol: string = location.protocol;
  @state() private hidden_ = dismissed();

  private dismiss() {
    try { localStorage.setItem(KEY, "1"); } catch { /* private mode: hide for this visit only */ }
    this.hidden_ = true;
  }

  render() {
    if (this.hidden_ || !this.url || this.protocol !== "http:") return nothing;
    return html`<div class="note glass" role="note">
      <a href=${this.url}>Install the app: open the https address</a>
      <button aria-label="Dismiss" @click=${this.dismiss}>${icon("close")}</button>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-https-link": HttpsLink } }
