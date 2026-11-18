import { LitElement, css, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ApiClient } from "@roomencore/client";
import { TOKEN_KEY, verifyToken } from "../pairing";
import { shared } from "../shared";

/** Paste the token once. Fires `paired` with the token when the server accepts it. */
@customElement("re-pairing")
export class PairingView extends LitElement {
  static styles = [shared, css`
    :host { display: grid; place-items: center; min-height: 100dvh; padding: var(--s4); box-sizing: border-box; }
    form { box-sizing: border-box; width: min(100%, 380px); padding: var(--s5); display: grid; gap: var(--s3); }
    h1 { margin: 0; font-size: 26px; font-weight: 500; letter-spacing: -.02em; }
    p { margin: 0; line-height: 1.5; }
    label { font-size: 13px; font-weight: 500; }
    input { font: 16px var(--font-mono); color: var(--fg); background: var(--track); border: 0;
      border-radius: var(--r-tile); padding: 12px; min-height: 44px; box-sizing: border-box; width: 100%; }
    .go { background: var(--fg); color: var(--bg); border-radius: 999px; font-weight: 500; box-shadow: var(--shadow-play); }
    .err { color: var(--danger); font-size: 13px; }
  `];

  @state() private error = "";
  @state() private busy = false;

  render() {
    return html`<form class="glass" @submit=${this.submit}>
      <h1>Connect RoomEncore</h1>
      <p class="muted">Paste the access token. It's in the RoomEncore log, or in the data folder as <span class="mono">token</span>.</p>
      <label for="t">Access token</label>
      <input id="t" name="token" autocomplete="off" autocapitalize="off" spellcheck="false" required
        aria-describedby="err" />
      <div id="err" class="err" role="alert">${this.error}</div>
      <button class="go" ?disabled=${this.busy}>${this.busy ? "Connecting…" : "Connect"}</button>
    </form>`;
  }

  private async submit(e: Event) {
    e.preventDefault();
    const token = (new FormData(e.target as HTMLFormElement).get("token") as string).trim();
    if (!token) return;
    this.busy = true;
    this.error = "";
    try {
      if (await verifyToken(new ApiClient(location.origin, token))) {
        localStorage.setItem(TOKEN_KEY, token);
        this.dispatchEvent(new CustomEvent("paired", { detail: token, bubbles: true, composed: true }));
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
