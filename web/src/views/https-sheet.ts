import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, HttpsStatus } from "@roomencore/client";
import { parts, shared } from "../shared";
import { partyStyles } from "./party-styles";
import { warnings } from "../https-status";

const GUIDE = "https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md";

const HEADLINE: Record<HttpsStatus["state"], string> = {
  off: "HTTPS is off. The web app needs it to be installed on a phone.",
  external: "Something else, such as a reverse proxy, handles HTTPS.",
  error: "HTTPS is set up but not working, so the server answers over http only.",
  on: "HTTPS is on.",
};

/** System › HTTPS: what works, what to fix, and whether this device can open the address. Fires `close`. */
@customElement("re-https")
export class HttpsSheet extends LitElement {
  static styles = [shared, parts, partyStyles, css`
    .body { font-size: 15px; }
    .warn { margin: var(--s2) 0; color: var(--danger); }
    a { color: inherit; overflow-wrap: anywhere; }
    .body ul { list-style: disc; padding-left: var(--s4); display: block; }
    .body li { display: list-item; min-height: 0; margin: var(--s2) 0; }
    .btns { margin-top: var(--s3); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) api: Pick<ApiClient, "httpsStatus"> | null = null;
  /** Rejects when this device can't reach the address. `no-cors`: any answer counts, an untrusted certificate doesn't. */
  @property({ attribute: false }) probe: (url: string) => Promise<unknown> = (url) =>
    fetch(url, { mode: "no-cors", signal: AbortSignal.timeout(10_000) });
  @property({ attribute: false }) now: () => number = Date.now;
  @state() private status: HttpsStatus | null = null;
  @state() private failed = false;
  @state() private result: "" | "testing" | "ok" | "blocked" = "";
  private asked = 0;

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) void this.load();
  }

  private async load() {
    if (!this.api) return;
    const n = ++this.asked;
    this.status = null; this.failed = false; this.result = "";
    try {
      const status = await this.api.httpsStatus();
      if (n === this.asked) this.status = status;
    } catch { if (n === this.asked) this.failed = true; }
  }

  private async test(address: string) {
    const n = this.asked;
    this.result = "testing";
    const ok = await this.probe(`${address}/api/v1/health`).then(() => true, () => false);
    if (n === this.asked) this.result = ok ? "ok" : "blocked";
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private body() {
    const s = this.status;
    if (this.failed) return html`<p class="err" role="alert">Couldn't check HTTPS. Update the server if it is old, or try again.</p>`;
    if (!s) return html`<p class="muted">Checking…</p>`;
    return html`
      <p>${HEADLINE[s.state]}</p>
      ${warnings(s, this.now()).map((w) => html`<p class="warn" data-warning=${w.key}>${w.text}</p>`)}
      ${s.state === "off" ? html`<p>It needs three things:</p>
        <ul>
          <li>A name, such as roomencore.example.com, that points at this server.</li>
          <li>A certificate for that name.</li>
          <li>The two settings that name its files: <code>certfile</code> and <code>keyfile</code> in the Home Assistant app,
            or <code>ROOMENCORE_CERTFILE</code> and <code>ROOMENCORE_KEYFILE</code> in Docker.</li>
        </ul>
        <p><a class="guide" href=${GUIDE} target="_blank" rel="noopener">How to set up HTTPS</a></p>` : nothing}
      ${s.address ? html`<p>Address: <a href=${s.address} target="_blank" rel="noopener">${s.address}</a></p>` : nothing}
      ${s.expires ? html`<p class="muted">Certificate valid until ${s.expires.slice(0, 10)}.</p>` : nothing}
      <p role="status">${this.result === "ok" ? "This device can open the address."
        : this.result === "blocked" ? "This device can't open the address. Likely causes: the certificate is not trusted here, the router blocks names that point to local addresses (DNS rebinding protection), or the name is not known to this device."
        : this.result === "testing" ? "Testing…" : nothing}</p>`;
  }

  render() {
    // In "error" the server answers over http only, so there is nothing to test.
    const address = this.status?.state === "error" ? null : this.status?.address;
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="HTTPS"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>HTTPS</h2><button class="close" @click=${this.close}>Close</button></div>
        <div class="scroll">
        <div class="body">${this.body()}</div>
        <div class="btns">
          ${address ? html`<button class="act primary" ?disabled=${this.result === "testing"} @click=${() => void this.test(address)}>Test from this device</button>` : nothing}
          <button class="act" @click=${() => void this.load()}>Check again</button>
        </div>
        </div>
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-https": HttpsSheet } }
