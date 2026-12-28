import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { shared } from "../shared";

/** Three seconds, longer for a sentence that takes longer to read. */
const showMs = (text: string) => Math.max(3000, text.length * 80);

/** A brief confirmation above the tab bar. Never takes focus; screen readers hear it through the live region.
 *  Bump `seq` to show the same text again. */
@customElement("re-toast")
export class Toast extends LitElement {
  static styles = [shared, css`
    /* Centred in what the safe areas leave, so it never runs under a camera column; a long message wraps. */
    :host { position: fixed; left: calc(var(--sa-l) + var(--s4)); right: calc(var(--sa-r) + var(--s4)); bottom: calc(var(--sa-b) + 150px);
      z-index: 50; pointer-events: none; display: flex; justify-content: center; }
    div { padding: var(--s2) var(--s4); border-radius: var(--r-panel); font-size: 15px; text-align: center; overflow-wrap: anywhere;
      opacity: 0; transform: translateY(8px); transition: opacity var(--t-sheet-out) var(--ease-in), transform var(--t-sheet-out) var(--ease-in); }
    div[data-show] { opacity: 1; transform: none; transition-duration: var(--t-state); transition-timing-function: var(--ease-out); }
    @media (prefers-reduced-motion: reduce) { div { transform: none; transition: opacity 150ms linear; } }
  `];

  @property() message = "";
  @property({ type: Number }) seq = 0;
  @state() private shown = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected willUpdate(changed: Map<string, unknown>) {
    if (!changed.has("message") && !changed.has("seq")) return;
    if (this.timer) clearTimeout(this.timer);
    this.shown = !!this.message;
    this.timer = this.message ? setTimeout(() => { this.shown = false; }, showMs(this.message)) : null;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.timer) clearTimeout(this.timer);
  }

  render() {
    return html`<div class="glass" role="status" aria-live="polite" ?data-show=${this.shown}>${this.message}</div>`;
  }
}
