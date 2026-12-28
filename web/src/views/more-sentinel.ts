import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { shared } from "../shared";

/** The nearest ancestor that scrolls, across shadow roots. The observer's margin only reaches ahead inside its root. */
function scroller(from: Element): Element | null {
  let n: Node | null = from.parentNode;
  while (n) {
    if (n instanceof Element && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
    n = n instanceof ShadowRoot ? n.host : n.parentNode;
  }
  return null;
}

/** The end of a list that has another page. When it scrolls near the viewport it fires `more` once; the owner appends
 *  the page below it, so nothing already on screen moves. It keeps one fixed height, so it never changes the layout
 *  itself. A failed page shows a button instead of retrying on its own. Without IntersectionObserver it is a button. */
@customElement("re-more")
export class MoreSentinel extends LitElement {
  static styles = [shared, css`
    :host { display: block; height: 64px; overflow-anchor: none; }
    .box { height: 100%; display: grid; place-items: center; text-align: center; }
    .note { margin: 0; font-size: 15px; }
    button { padding: 0 var(--s4); height: 44px; border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
  `];

  /** A page is being fetched. */
  @property({ type: Boolean }) busy = false;
  /** The last page didn't load. */
  @property({ type: Boolean }) failed = false;

  private io: IntersectionObserver | null = null;
  private auto = false;

  private ask() { this.dispatchEvent(new CustomEvent("more", { bubbles: true, composed: true })); }

  connectedCallback() {
    super.connectedCallback();
    this.auto = typeof IntersectionObserver !== "undefined";
    if (!this.auto) return;
    // Start fetching before the end is reached, so the list is usually longer by the time you get there.
    this.io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !this.busy && !this.failed) this.ask();
    }, { root: scroller(this), rootMargin: "0px 0px 600px 0px" });
    this.io.observe(this);
  }

  disconnectedCallback() {
    this.io?.disconnect();
    this.io = null;
    super.disconnectedCallback();
  }

  protected updated(changed: Map<string, unknown>) {
    // A short page can leave the end in view: look again, since nothing else would tell us.
    if (this.io && changed.get("busy") === true && !this.busy && !this.failed) {
      this.io.unobserve(this);
      this.io.observe(this);
    }
  }

  render() {
    if (this.failed) {
      return html`<div class="box"><div><p class="note muted">Couldn't load more.</p>
        <button @click=${() => this.ask()}>Try again</button></div></div>`;
    }
    if (!this.auto) {
      return html`<div class="box"><button ?disabled=${this.busy} @click=${() => this.ask()}>${this.busy ? "Loading…" : "Show more"}</button></div>`;
    }
    return html`<div class="box" aria-busy=${this.busy ? "true" : "false"}>${this.busy ? html`<p class="note muted">Loading…</p>` : ""}</div>`;
  }
}
