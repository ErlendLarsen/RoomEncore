import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import type { ApiClient, PairingCode } from "@roomencore/client";
import { parts, shared } from "../shared";
import { partyStyles } from "./party-styles";
import { qrSvg } from "../qr";

type Api = Pick<ApiClient, "createPairingCode">;

const left = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Add a phone: a one-time 6-digit code and its QR, with a countdown. Fires `close`. */
@customElement("re-pair-phone")
export class PairPhoneSheet extends LitElement {
  static styles = [shared, parts, partyStyles, css`
    .digits { font: 500 44px var(--font-mono); letter-spacing: .12em; text-align: center; margin: var(--s3) 0 0; }
    .time { text-align: center; font-size: 15px; margin: var(--s2) 0; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) api: Api | null = null;
  /** Clock in ms (tests pass a fixed one). */
  @property({ attribute: false }) now: () => number = Date.now;
  @state() private code: PairingCode | null = null;
  @state() private secs = 0;
  @state() private busy = false;
  @state() private error = "";
  private timer: ReturnType<typeof setInterval> | null = null;

  willUpdate(changed: Map<string, unknown>) {
    if (!changed.has("open")) return;
    if (this.open) void this.fresh(); else { this.stop(); this.code = null; this.secs = 0; this.error = ""; }
  }

  disconnectedCallback() { super.disconnectedCallback(); this.stop(); }

  private stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  private tick = () => {
    this.secs = this.code ? Math.max(0, Math.ceil(this.code.expires_at - this.now() / 1000)) : 0;
    if (!this.secs) this.stop();
  };

  private async fresh() {
    if (!this.api || this.busy) return;
    this.busy = true; this.error = "";
    try {
      const code = await this.api.createPairingCode();
      if (!this.open) return;  // closed while it was on its way: show nothing old next time
      this.code = code;
      this.stop(); this.tick();
      if (this.secs) this.timer = setInterval(this.tick, 1000);
    } catch { this.error = "Couldn't make a code. Try again."; } finally { this.busy = false; }
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private body() {
    const c = this.code;
    if (!c) return this.error ? nothing : html`<p class="hint muted">Making a code…</p>`;
    if (!this.secs) return html`<p class="time muted">This code has expired.</p>`;
    return html`
      <p class="digits" aria-label="Code ${c.code.split("").join(" ")}">${c.code.slice(0, 3)} ${c.code.slice(3)}</p>
      <p class="time muted" aria-live="off">Works for ${left(this.secs)}, once.</p>
      <div class="qr" aria-label="QR code that connects a phone">${unsafeSVG(qrSvg(c.pair_url))}</div>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Add a phone"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Add a phone</h2><button class="close" @click=${this.close}>Close</button></div>
        <div class="scroll">
        <p class="hint muted">Scan the code with the phone's camera, or open RoomEncore on it and type the digits.
          The phone gets full access, like this device.</p>
        ${this.body()}
        <p class="err" role="alert">${this.error}</p>
        <div class="btns"><button class="act new" ?disabled=${this.busy} @click=${() => void this.fresh()}>New code</button></div>
        </div>
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-pair-phone": PairPhoneSheet } }
