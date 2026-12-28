import { LitElement, css, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { shared } from "../shared";
import { icon } from "../icons";

const KEY = "roomencore.installHintDismissed";

function dismissed(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

/** One-time tip for iOS Safari: add the app to the Home Screen. */
@customElement("re-install-hint")
export class InstallHint extends LitElement {
  static styles = [shared, css`
    /* Above the dock (--dock-h comes from re-app; the pairing screen has none), never over a header control. */
    :host { position: fixed; left: 0; right: 0; bottom: calc(max(var(--dock-h, 0px), var(--sa-b)) + var(--s2)); z-index: 20; pointer-events: none;
      padding: 0 calc(var(--s4) + var(--sa-r)) 0 calc(var(--s4) + var(--sa-l)); }
    .note { pointer-events: auto; display: flex; align-items: center; gap: var(--s3); max-width: 480px; margin: 0 auto;
      padding: var(--s3) var(--s4); border-radius: 14px; color: var(--fg); box-shadow: var(--shadow-glass); font-size: 14px; }
    .note p { margin: 0; flex: 1; }
    button { --icon: 18px; flex: none; }
  `];

  @state() private hidden_ = dismissed() || (navigator as unknown as { standalone?: boolean }).standalone !== false;

  private dismiss() {
    try { localStorage.setItem(KEY, "1"); } catch { /* private mode: hide for this visit only */ }
    this.hidden_ = true;
  }

  render() {
    if (this.hidden_) return html``;
    return html`<div class="note glass" role="note">
      <p>Tap Share, then <strong>Add to Home Screen</strong> to open RoomEncore like an app.</p>
      <button aria-label="Dismiss" @click=${this.dismiss}>${icon("close")}</button>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-install-hint": InstallHint } }
