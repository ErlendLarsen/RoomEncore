import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Touch-friendly volume bar. Relative drag: a tap does nothing, dragging moves the value from where it was. */
@customElement("re-volume")
export class Volume extends LitElement {
  static styles = css`
    :host { display: block; position: relative; overflow: hidden; border-radius: inherit; touch-action: pan-y;
      cursor: pointer; user-select: none; -webkit-user-select: none; }
    :host([disabled]) { opacity: .4; cursor: default; }
    :host(:focus-visible) { outline: 2px solid var(--fg); }
    .fill { position: absolute; inset: 0 auto 0 0; width: var(--pct, 0%); background: var(--fill, rgb(255 255 255 / .16)); }
    .thumb { position: absolute; top: 0; bottom: 0; left: var(--pct, 0%); width: 2px; margin-left: -2px;
      background: rgb(255 255 255 / .5); }
  `;

  @property({ type: Number }) value = 0;
  @property() label = "Volume";
  @property({ type: Boolean, reflect: true }) disabled = false;
  @state() private drag: number | null = null;
  private activeId: number | null = null;
  private x0 = 0;
  private v0 = 0;

  private get shown() { return this.drag ?? this.value; }

  connectedCallback() {
    super.connectedCallback();
    this.setAttribute("role", "slider");
    this.addEventListener("pointerdown", this.down);
    this.addEventListener("pointermove", this.move);
    this.addEventListener("pointerup", this.end);
    this.addEventListener("pointercancel", this.end);
    this.addEventListener("keydown", this.keys);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerdown", this.down);
    this.removeEventListener("pointermove", this.move);
    this.removeEventListener("pointerup", this.end);
    this.removeEventListener("pointercancel", this.end);
    this.removeEventListener("keydown", this.keys);
  }

  protected willUpdate() {
    this.setAttribute("aria-valuemin", "0");
    this.setAttribute("aria-valuemax", "100");
    this.setAttribute("aria-valuenow", String(this.shown));
    this.setAttribute("aria-label", this.label);
    this.setAttribute("aria-disabled", String(this.disabled));
    this.tabIndex = this.disabled ? -1 : 0;
    this.style.setProperty("--pct", `${this.shown}%`);
  }

  private emit(v: number) {
    this.dispatchEvent(new CustomEvent<number>("volume", { detail: v, bubbles: true, composed: true }));
  }

  private down = (e: Event) => {
    if (this.disabled || this.activeId !== null) return;
    const p = e as PointerEvent;
    this.activeId = p.pointerId;
    this.x0 = p.clientX;
    this.v0 = this.value;
    this.drag = this.value;
    this.setPointerCapture?.(p.pointerId);
  };

  private move = (e: Event) => {
    if (this.drag === null || (e as PointerEvent).pointerId !== this.activeId) return;
    const w = this.getBoundingClientRect().width || 1;
    const v = clamp(this.v0 + ((e as PointerEvent).clientX - this.x0) / w * 100);
    if (v === this.drag) return;
    this.drag = v;
    this.emit(v);
  };

  private end = (e: Event) => {
    if ((e as PointerEvent).pointerId !== this.activeId) return;
    this.activeId = null;
    this.drag = null;
  };

  private keys = (e: KeyboardEvent) => {
    if (this.disabled) return;
    const step: Record<string, number> = { ArrowRight: 2, ArrowUp: 2, ArrowLeft: -2, ArrowDown: -2, PageUp: 10, PageDown: -10 };
    let v: number;
    if (e.key === "Home") v = 0;
    else if (e.key === "End") v = 100;
    else if (step[e.key] !== undefined) v = clamp(this.value + step[e.key]!);
    else return;
    e.preventDefault();
    if (v !== this.value) { this.value = v; this.emit(v); }
  };

  render() {
    return html`<div class="fill" part="fill"></div><div class="thumb"></div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-volume": Volume } }
