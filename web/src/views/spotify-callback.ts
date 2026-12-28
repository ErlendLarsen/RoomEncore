import { LitElement, css, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { spotifyFinish } from "@roomencore/client";
import { shared } from "../shared";

/** Where the relay page sends the browser after Spotify: finishes the sign-in with the full address, no token needed. */
@customElement("re-spotify-callback")
export class SpotifyCallback extends LitElement {
  static styles = [shared, css`p { margin: 0; padding: var(--s5) var(--s4); text-align: center; color: var(--fg-2); }
    a { display: flex; justify-content: center; align-items: center; min-height: 44px; color: var(--fg); }`];

  /** Test seams; the app uses this origin and the real fetch. */
  baseUrl = location.origin;
  fetchFn: typeof fetch = (...a) => fetch(...a);

  @state() private phase: "busy" | "done" | "failed" = "busy";

  connectedCallback() {
    super.connectedCallback();
    void this.finish();
  }

  private async finish() {
    try {
      await spotifyFinish(this.baseUrl, location.href, this.fetchFn);
      this.phase = "done";
    } catch {
      this.phase = "failed";
    }
    history.replaceState(null, "", "/");
  }

  render() {
    const text = this.phase === "busy" ? "Linking Spotify…"
      : this.phase === "done" ? "Spotify is linked. You can go back to RoomEncore."
      : "That sign-in didn't work. Start again from Music accounts.";
    return html`<p role="status">${text}</p><p><a href="/">Open RoomEncore</a></p>`;
  }
}
