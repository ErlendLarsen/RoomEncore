import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";

const SLOP = 6;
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
  private y0 = 0;
  private v0 = 0;

  private get shown() { return this.drag ?? this.value; }

  connectedCallback() {
    super.connectedCallback();
    this.setAttribute("role", "slider");
    this.addEventListener("pointerdown", this.down);
    this.addEventListener("pointermove", this.move);
    this.addEventListener("pointerup", this.end);
    this.addEventListener("pointercancel", this.cancel);
    this.addEventListener("lostpointercapture", this.cancel);
    this.addEventListener("keydown", this.keys);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener("pointerdown", this.down);
    this.removeEventListener("pointermove", this.move);
    this.removeEventListener("pointerup", this.end);
    this.removeEventListener("pointercancel", this.cancel);
    this.removeEventListener("lostpointercapture", this.cancel);
    this.removeEventListener("keydown", this.keys);
  }

  protected willUpdate() {
    if (this.disabled && this.activeId !== null) this.reset();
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
    const p = e as PointerEvent;
    if (this.disabled || this.activeId !== null || p.button !== 0) return;
    this.activeId = p.pointerId;
    this.x0 = p.clientX;
    this.y0 = p.clientY;
    this.v0 = this.value;
    this.setPointerCapture?.(p.pointerId);
  };

  private move = (e: Event) => {
    const p = e as PointerEvent;
    if (this.activeId === null || p.pointerId !== this.activeId) return;
    if (this.disabled) return this.reset();
    if (this.drag === null) {
      const dx = Math.abs(p.clientX - this.x0), dy = Math.abs(p.clientY - this.y0);
      if (Math.max(dx, dy) < SLOP) return;
      if (dx <= dy) {
        // Vertical scroll: never start a drag for this pointer.
        const id = this.activeId;
        this.activeId = null;
        this.releasePointerCapture?.(id);
        return;
      }
      this.x0 = p.clientX; // measure from the threshold point so there is no jump
      this.drag = this.v0;
      return;
    }
    const w = this.getBoundingClientRect().width || 1;
    const v = clamp(this.v0 + (p.clientX - this.x0) / w * 100);
    if (v === this.drag) return;
    this.drag = v;
    this.emit(v);
  };

  private reset() {
    this.activeId = null;
    this.drag = null;
  }

  private end = (e: Event) => {
    if ((e as PointerEvent).pointerId !== this.activeId) return;
    this.reset();
  };

  private cancel = (e: Event) => {
    if ((e as PointerEvent).pointerId !== this.activeId) return;
    const dragged = this.drag !== null && this.drag !== this.v0;
    this.reset();
    if (dragged) this.emit(this.v0);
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
