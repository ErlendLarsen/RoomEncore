import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ApiClient, claimPairing } from "@roomencore/client";
import { TOKEN_KEY, pairError, verifyToken } from "../pairing";
import { shared } from "../shared";

/** Enter a 6-digit code from a paired device, or paste the token. Fires `paired` with the token when it works. */
@customElement("re-pairing")
export class PairingView extends LitElement {
  static styles = [shared, css`
    :host { display: grid; place-items: center; min-height: 100dvh; padding: var(--s4); box-sizing: border-box; }
    .card { box-sizing: border-box; width: min(100%, 380px); padding: var(--s5); display: grid; gap: var(--s5); }
    form { display: grid; gap: var(--s3); }
    .code input { font-size: 28px; letter-spacing: .3em; text-align: center; }
    hr { border: 0; border-top: 1px solid var(--track); margin: 0; width: 100%; }
    h1 { margin: 0; font-size: 26px; font-weight: 500; letter-spacing: -.02em; }
    p { margin: 0; line-height: 1.5; }
    label { font-size: 13px; font-weight: 500; }
    input { font: 16px var(--font-mono); color: var(--fg); background: var(--track); border: 0;
      border-radius: var(--r-tile); padding: 12px; min-height: 44px; box-sizing: border-box; width: 100%; }
    .go { background: var(--fg); color: var(--bg); border-radius: 999px; font-weight: 500; box-shadow: var(--shadow-play); }
    .err { color: var(--danger); font-size: 13px; }
  `];

  /** Shown under the code field, e.g. when the app's own `#pair=` claim failed. */
  @property() notice = "";
  /** Swaps a code for the token (tests pass a fake). */
  @property({ attribute: false }) claim: (code: string) => Promise<string> = (code) => claimPairing(location.origin, code);
  @state() private error = "";
  @state() private busy = false;

  render() {
    return html`<div class="card glass">
      <h1>Connect RoomEncore</h1>
      <form class="code" @submit=${this.submitCode}>
        <p class="muted">On a phone or computer that's already connected, open Settings › Add a phone, then type the code.</p>
        <label for="c">Code</label>
        <input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="\\d{6}" maxlength="6" required
          aria-describedby="code-err" />
        <div id="code-err" class="err" role="alert">${this.notice}</div>
        <button class="go" ?disabled=${this.busy}>${this.busy ? "Connecting…" : "Connect"}</button>
      </form>
      <hr />
      <form @submit=${this.submit}>
        <p class="muted">Or paste the access token. It's in the RoomEncore log, or in the data folder as <span class="mono">token</span>.</p>
        <label for="t">Access token</label>
        <input id="t" name="token" autocomplete="off" autocapitalize="off" spellcheck="false" required
          aria-describedby="err" />
        <div id="err" class="err" role="alert">${this.error}</div>
        <button class="go" ?disabled=${this.busy}>${this.busy ? "Connecting…" : "Connect with token"}</button>
      </form>
    </div>`;
  }

  private done(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
    this.dispatchEvent(new CustomEvent("paired", { detail: token, bubbles: true, composed: true }));
  }

  private async submitCode(e: Event) {
    e.preventDefault();
    const code = (new FormData(e.target as HTMLFormElement).get("code") as string).trim();
    if (!code) return;
    this.busy = true;
    this.notice = "";
    try { this.done(await this.claim(code)); } catch (err) { this.notice = pairError(err); } finally { this.busy = false; }
  }

  private async submit(e: Event) {
    e.preventDefault();
    const token = (new FormData(e.target as HTMLFormElement).get("token") as string).trim();
    if (!token) return;
    this.busy = true;
    this.error = "";
    try {
      if (await verifyToken(new ApiClient(location.origin, token))) {
        this.done(token);
      } else {
        this.error = "That token wasn't accepted. Copy it again from the RoomEncore log.";
      }
    } catch {
      this.error = "Can't reach the RoomEncore server. Check that it's running and on this network.";
    } finally {
      this.busy = false;
    }
  }
}
