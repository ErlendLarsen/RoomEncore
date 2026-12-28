import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { progressAt } from "../progress";
import { type QueueModel, playNextTarget, startTimes } from "../queue-model";
import { type QueueAction, loadSwipeSettings } from "../settings";
import { parts, shared } from "../shared";
import { songRef, type ViewLinks } from "../song-ref";
import { classifySwipe } from "../swipe";
import { cover, outsideQueue } from "./bits";
import { clearQueue } from "./your-queue";

const ROW = 60;
const OVERSCAN = 6;
const LONG_PRESS_MS = 500;
const SLOP = 8;
const LABEL: Record<QueueAction, string> = { play_next: "Play next", remove: "Remove" };
const ICON = { play_next: "playNext", remove: "remove" } as const;
const EDGE = 56; // px from the list's top or bottom where a dragged row scrolls the list
const SCROLL_MAX = 14; // px per frame at the very edge
const hhmm = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

/** A row being dragged by its handle: where it started, how far the pointer has moved, where it would land. */
interface Reorder { from: number; to: number; y0: number; scroll0: number; dy: number; clientY: number; id: number }

interface Drag { pos: number; el: HTMLElement; x0: number; y0: number; t0: number; dx: number; dy: number; axis: "x" | "y" | null }

/** The group's Sonos queue as a sheet. Only the visible rows exist, so a queue of thousands stays light. */
@customElement("re-queue")
export class QueueView extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { top: calc(var(--sa-t) + 24px); max-height: none; display: flex; flex-direction: column;
      border-radius: var(--r-sheet) var(--r-sheet) 0 0; }
    .head { touch-action: none; display: flex; align-items: center; justify-content: space-between; padding: var(--s2) var(--s2) 0 var(--s4); }
    h2 { margin: 0; font-size: 17px; font-weight: 600; }
    .acts { display: flex; align-items: center; gap: var(--s2); }
    .count { font-size: 11px; }
    /* Text actions, not pills: a destructive one in the danger colour, so the title stays the loudest thing in the header. */
    .head button.glass[data-clear], .head button.glass[data-played] { min-height: 44px; padding: 0 var(--s3); border-radius: 999px; font-size: 15px;
      background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; color: var(--fg-2); }
    .head button.glass[data-clear] { color: var(--danger); }
    .list { flex: 1; overflow-y: auto; overscroll-behavior: contain; position: relative;
      padding-bottom: var(--sa-b); }
    .spacer { position: relative; }
    .slot { position: absolute; left: 0; right: 0; height: ${ROW}px; overflow: hidden; }
    .under { position: absolute; inset: 2px var(--s2); border-radius: var(--r-tile); display: flex; align-items: center;
      padding: 0 var(--s4); gap: var(--s2); font-size: 13px; font-weight: 500; background: var(--track); color: var(--fg-2);
      opacity: 0; transition: background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out); }
    .under[data-dir=left] { justify-content: flex-end; }
    .slot[data-dir] .under { opacity: 1; }
    .under[data-armed] { background: rgb(var(--art)); color: #fff; }
    .under[data-armed][data-act=remove] { background: var(--danger); color: var(--bg); }
    .row { position: absolute; inset: 0 var(--s2); display: flex; align-items: center; gap: var(--s3);
      padding: 0 0 0 var(--s2); border-radius: var(--r-tile); touch-action: pan-y; user-select: none; -webkit-user-select: none;
      background: transparent; transition: transform var(--t-state) var(--ease-out), opacity var(--t-state) var(--ease-out); }
    .slot[data-dir] .row { background: var(--bg); }
    .row[data-now] { background: rgb(var(--art) / .32); }
    .row[data-past] { opacity: .5; }
    .main { flex: 1; min-width: 0; justify-content: flex-start; gap: var(--s3); text-align: left; transform: none !important; }
    .art { width: 44px; height: 44px; --icon: 18px; }
    .t { flex: 1; min-width: 0; }
    .t b, .t span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .t b { font-weight: 500; font-size: 15px; }
    .t span { font-size: 13px; }
    .at { font-size: 11px; }
    .more { --icon: 18px; color: var(--fg-2); }
    .grip { --icon: 18px; color: var(--fg-2); width: 44px; height: 44px; flex: none; display: grid; place-items: center;
      touch-action: none; cursor: grab; border-radius: var(--r-tile); }
    .grip:focus-visible { outline: 2px solid var(--fg); }
    .slot[data-lift] { z-index: 3; overflow: visible; }
    .slot[data-lift] .row { background: var(--bg); box-shadow: var(--shadow-glass); cursor: grabbing; transition: none; }
    .slot[data-shift] { transition: transform var(--t-state) var(--ease-out); }
    @media (prefers-reduced-motion: reduce) { .slot[data-shift] { transition: none; } }
    .menu { position: absolute; inset: auto var(--s2) calc(var(--sa-b) + var(--s2)); z-index: 2;
      padding: var(--s2); display: grid; gap: 2px; animation: rise var(--t-state) var(--ease-out);
      background: color-mix(in srgb, var(--bg) 94%, transparent); }
    .menu p { margin: var(--s1) var(--s3) var(--s2); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .menu button { justify-content: flex-start; gap: var(--s3); padding: 0 var(--s3); border-radius: var(--r-tile); font-size: 15px; }
    .menu .danger { color: var(--danger); }
    .menuScrim { position: absolute; inset: 0; z-index: 1; background: var(--scrim); border-radius: inherit; animation: fade var(--t-state) var(--ease-out); }
    :host([inline]) { display: block; container-type: inline-size; }
    /* A narrow dashboard column: the title keeps its room; the start times and then the covers give way. */
    @container (max-width: 340px) { .at.mono { display: none; } }
    @container (max-width: 270px) { .row .art { display: none; } }
    :host([inline]) .sheet { position: relative; inset: auto; height: 100%; z-index: auto; pointer-events: auto; }
    :host([inline]) .sheet .panel { visibility: inherit; position: relative; inset: auto; width: auto; margin: 0; height: 100%; max-height: none; transform: none; opacity: 1;
      transition: none; border-radius: var(--r-panel); }
    :host([inline]) .head { touch-action: auto; padding-bottom: var(--s2); }
    @keyframes fade { from { opacity: 0; } }
    @keyframes rise { from { transform: translateY(12px); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) {
      .row { transition: opacity var(--t-state) linear; }
      .menu { animation-name: fade; }
    }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  /** Embedded in a card: always shown, no scrim, no close button, no swipe to close; the host sets the height. */
  @property({ type: Boolean, reflect: true }) inline = false;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) model: QueueModel | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  /** Providers that can show a song's album and artist. Empty by default, so the HA cards offer neither. */
  @property({ attribute: false }) links: string[] = [];
  /** Bumped by the owner when the model's data changes. */
  @property({ type: Number }) rev = 0;
  @state() private top = 0;
  @state() private menu: number | null = null;
  @query(".list") private list!: HTMLElement;
  private drag: Drag | null = null;
  @state() private reorder: Reorder | null = null;
  private scrollTimer = 0;
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private swallowClick = false;
  private settings = loadSwipeSettings();
  private scrolledOnOpen = false;

  private sheetDrag: { id: number; y0: number; t0: number; dy: number } | null = null;
  @query(".panel") private panel!: HTMLElement;

  private headDown(e: PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    this.sheetDrag = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  private headMove(e: PointerEvent) {
    const d = this.sheetDrag;
    if (!d || e.pointerId !== d.id) return;
    d.dy = e.clientY - d.y0;
    this.panel.style.transition = "none";
    this.panel.style.transform = `translateY(${Math.max(0, d.dy)}px)`;
  }

  private headUp(e: PointerEvent) {
    const d = this.sheetDrag;
    if (!d || e.pointerId !== d.id) return;
    this.sheetDrag = null;
    const dt = e.timeStamp - d.t0;
    const shut = e.type === "pointerup" && (d.dy >= 120 || (d.dy >= 50 && dt <= 150));
    this.panel.style.transition = "";
    this.panel.style.transform = "";
    if (shut) this.close();
  }

  private close = () => { this.menu = null; this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true })); };

  private range(): [number, number] {
    const h = this.list?.clientHeight || 800;
    const total = this.model?.total ?? 0;
    return [Math.max(0, Math.floor(this.top / ROW) - OVERSCAN), Math.min(total, Math.ceil((this.top + h) / ROW) + OVERSCAN)];
  }

  protected willUpdate(changed: Map<string, unknown>) {
    // Another group: the menu's row position and the scroll belong to the old queue.
    const before = changed.get("group") as Group | null | undefined;
    if (before && before.id !== this.group?.id) { this.menu = null; this.scrolledOnOpen = false; this.top = 0; }
    if (changed.has("open") && this.open) this.settings = loadSwipeSettings();
    if (this.open && this.model) {
      const [from, to] = this.range();
      this.model.ensure(from, Math.max(to, from + 1));
    }
  }

  protected updated() {
    // Open at the current track, so "what's next" is in view.
    // Retried until rows exist: an empty list clamps the scroll to 0.
    if (this.open && !this.scrolledOnOpen && this.list && this.group && (this.model?.total ?? 0) > 0) {
      this.list.scrollTop = Math.max(0, (this.group.queue_position ?? this.group.resume_position ?? 0) - 1) * ROW;
      this.top = this.list.scrollTop;
      this.scrolledOnOpen = true;
    }
    if (!this.open) { this.menu = null; this.scrolledOnOpen = false; }
  }

  /** Run a queue action on `pos`: optimistic in the model, then the server, then a reload for the truth. */
  private run(act: QueueAction | "play", pos: number) {
    const g = this.group, m = this.model, a = this.actions;
    this.menu = null;
    if (!g || !m || !a) return;
    const cur = g.queue_position ?? -1;
    if (act === "play") return a.playFromQueue(g.id, pos);
    if (act === "remove") { m.remove(pos); return void a.removeFromQueue(g.id, pos).then(() => m.reload()); }
    const to = playNextTarget(pos, cur);
    if (to === pos) return;
    m.move(pos, to);
    void a.moveInQueue(g.id, pos, to).then(() => m.reload());
  }

  /** Where the dragged row would land, from how far the pointer has moved (including scrolling meanwhile). */
  private target(r: Reorder, total: number) {
    return Math.max(0, Math.min(total - 1, Math.round((r.from * ROW + r.dy) / ROW)));
  }

  private gripDown(e: PointerEvent, pos: number) {
    if (e.button !== 0 || this.reorder) return;
    e.preventDefault();
    e.stopPropagation();
    this.clearPress();
    this.drag = null;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    this.reorder = { from: pos, to: pos, y0: e.clientY, scroll0: this.list.scrollTop, dy: 0, clientY: e.clientY, id: e.pointerId };
  }

  private gripMove(e: PointerEvent) {
    const r = this.reorder;
    if (!r || e.pointerId !== r.id) return;
    this.reorder = this.moved({ ...r, clientY: e.clientY });
    this.autoScroll();
  }

  private moved(r: Reorder): Reorder {
    const dy = r.clientY - r.y0 + (this.list.scrollTop - r.scroll0);
    const next = { ...r, dy };
    return { ...next, to: this.target(next, this.model?.total ?? 0) };
  }

  /** Near the list's top or bottom edge a dragged row scrolls the list, faster the closer it gets. */
  private autoScroll() {
    if (this.scrollTimer) return;
    const step = () => {
      this.scrollTimer = 0;
      const r = this.reorder;
      if (!r) return;
      const box = this.list.getBoundingClientRect();
      const inTop = box.top + EDGE - r.clientY, inBottom = r.clientY - (box.bottom - EDGE);
      const v = inTop > 0 ? -Math.min(1, inTop / EDGE) * SCROLL_MAX : inBottom > 0 ? Math.min(1, inBottom / EDGE) * SCROLL_MAX : 0;
      if (!v) return;
      const before = this.list.scrollTop;
      this.list.scrollTop = before + v;
      if (this.list.scrollTop === before) return;  // at the end of the list
      this.top = this.list.scrollTop;
      this.reorder = this.moved(r);
      this.scrollTimer = requestAnimationFrame(step);
    };
    this.scrollTimer = requestAnimationFrame(step);
  }

  private gripUp(e: PointerEvent) {
    const r = this.reorder;
    if (!r || e.pointerId !== r.id) return;
    this.reorder = null;
    if (this.scrollTimer) cancelAnimationFrame(this.scrollTimer);
    this.scrollTimer = 0;
    if (e.type === "pointerup" && r.to !== r.from) this.moveRow(r.from, r.to);
  }

  private moveRow(from: number, to: number) {
    const g = this.group, m = this.model, a = this.actions;
    if (!g || !m || !a || from === to || to < 0 || to >= m.total) return;
    m.move(from, to);
    void a.moveInQueue(g.id, from, to).then(() => m.reload());
  }

  /** Keyboard: arrow keys on the handle move the row one place. */
  private gripKey(e: KeyboardEvent, pos: number) {
    const to = e.key === "ArrowUp" ? pos - 1 : e.key === "ArrowDown" ? pos + 1 : null;
    if (to === null) return;
    e.preventDefault();
    this.moveRow(pos, to);
  }

  private clearPlayed() {
    const g = this.group, m = this.model;
    if (g && m) void this.actions?.clearPlayed(g.id).then(() => m.reload());
  }

  private clear() {
    if (this.group && this.model) clearQueue(this.actions, this.group.id, this.model);
  }

  private addToPlaylist(pos: number) {
    const g = this.group;
    this.menu = null;
    if (g) this.dispatchEvent(new CustomEvent("playlist-add", { detail: { group_id: g.id, queue_position: pos }, bubbles: true, composed: true }));
  }

  private viewLinks(ref: string, to: ViewLinks["to"]) {
    this.menu = null;
    this.dispatchEvent(new CustomEvent<ViewLinks>("view-links", { detail: { ref, to }, bubbles: true, composed: true }));
  }

  private down(e: PointerEvent, pos: number) {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".more, .grip")) return;
    const el = e.currentTarget as HTMLElement;
    this.drag = { pos, el, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, dx: 0, dy: 0, axis: null };
    this.swallowClick = false;
    this.pressTimer = setTimeout(() => { this.swallowClick = true; this.drag = null; this.menu = pos; }, LONG_PRESS_MS);
  }

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    d.dx = e.clientX - d.x0; d.dy = e.clientY - d.y0;
    if (!d.axis && Math.hypot(d.dx, d.dy) > SLOP) {
      this.clearPress();
      d.axis = Math.abs(d.dx) > Math.abs(d.dy) ? "x" : "y";
      if (d.axis === "y") { this.drag = null; return; } // a scroll, not a swipe
      d.el.setPointerCapture(e.pointerId);
      this.swallowClick = true;
    }
    if (d.axis !== "x") return;
    const slot = d.el.parentElement!;
    const dir = d.dx > 0 ? "right" : "left";
    const act = dir === "right" ? this.settings.swipeRight : this.settings.swipeLeft;
    const under = slot.querySelector<HTMLElement>(".under")!;
    const armed = Math.abs(d.dx) >= 80;
    if (slot.dataset.dir !== dir) {
      slot.dataset.dir = dir;
      under.dataset.dir = dir;
      under.dataset.act = act;
      under.querySelector("span")!.textContent = LABEL[act];
    }
    if (armed !== under.hasAttribute("data-armed")) { under.toggleAttribute("data-armed", armed); if (armed) navigator.vibrate?.(8); }
    d.el.style.transition = "none";
    d.el.style.transform = `translateX(${d.dx}px)`;
  }

  private up(e: PointerEvent) {
    this.clearPress();
    const d = this.drag;
    this.drag = null;
    if (!d || d.axis !== "x") return;
    const swipe = classifySwipe(d.dx, d.dy, e.timeStamp - d.t0);
    const act = swipe && (swipe === "right" ? this.settings.swipeRight : this.settings.swipeLeft);
    const slot = d.el.parentElement!;
    d.el.style.transition = "";
    const reset = () => { d.el.style.transform = ""; delete slot.dataset.dir; slot.querySelector(".under")?.removeAttribute("data-armed"); };
    if (act === "remove") {
      d.el.style.transform = `translateX(${swipe === "right" ? "" : "-"}110%)`;
      d.el.style.opacity = "0";
      setTimeout(() => { reset(); d.el.style.opacity = ""; this.run("remove", d.pos); }, 160);
    } else {
      reset();
      if (act) this.run(act, d.pos);
    }
  }

  private clearPress() { if (this.pressTimer) clearTimeout(this.pressTimer); this.pressTimer = null; }

  private row(pos: number, cur: number, times: Map<number, Date>) {
    const item = this.model!.item(pos);
    const t = item?.track;
    const at = times.get(pos);
    const r = this.reorder;
    const lift = r?.from === pos;
    const shift = r && !lift ? (pos > r.from && pos <= r.to ? -ROW : pos < r.from && pos >= r.to ? ROW : 0) : 0;
    const style = `top:${pos * ROW}px${lift ? `;transform:translateY(${r!.dy}px)` : shift ? `;transform:translateY(${shift}px)` : ""}`;
    return html`<div class="slot" style=${style} data-row ?data-lift=${lift} ?data-shift=${!!r && !lift}>
      <div class="under"><span></span></div>
      <div class="row" ?data-now=${pos === cur} ?data-past=${pos < cur}
        @pointerdown=${(e: PointerEvent) => this.down(e, pos)} @pointermove=${this.move} @pointerup=${this.up}
        @pointercancel=${this.up} @contextmenu=${(e: Event) => e.preventDefault()}>
        <button class="main" aria-label="Play ${t?.title ?? `track ${pos + 1}`}"
          @click=${() => { if (!this.swallowClick) this.run("play", pos); }}>
          ${cover(t)}
          <div class="t"><b>${t?.title ?? "…"}</b><span class="muted">${t?.artist ?? ""}</span></div>
          ${pos === cur ? html`<span class="at muted">Now</span>`
            : at ? html`<span class="at mono muted">${hhmm.format(at)}</span>` : nothing}
        </button>
        <button class="more" aria-label="More for ${t?.title ?? `track ${pos + 1}`}" @click=${() => { this.menu = pos; }}>${icon("more")}</button>
        <button class="grip" aria-label="Reorder ${t?.title ?? `track ${pos + 1}`}" title="Drag to reorder"
          @pointerdown=${(e: PointerEvent) => this.gripDown(e, pos)} @pointermove=${this.gripMove}
          @pointerup=${this.gripUp} @pointercancel=${this.gripUp}
          @keydown=${(e: KeyboardEvent) => this.gripKey(e, pos)}>${icon("grip")}</button>
      </div>
    </div>`;
  }

  private menuView(pos: number) {
    const t = this.model?.item(pos)?.track;
    const cur = this.group?.queue_position ?? -1;
    const ref = t ? songRef({ uri: t.uri }, this.links) : null;
    return html`<div class="menuScrim" @click=${() => { this.menu = null; }}></div>
      <div class="menu glass" role="menu" aria-label="Actions for ${t?.title ?? "track"}"
        @keydown=${(e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); this.menu = null; } }}>
        <p class="muted">${t?.title ?? ""}</p>
        <button role="menuitem" @click=${() => this.run("play", pos)}>${icon("play")}Play now</button>
        ${pos !== cur ? html`<button role="menuitem" @click=${() => this.run("play_next", pos)}>${icon("playNext")}Play next</button>` : nothing}
        <button role="menuitem" @click=${() => this.addToPlaylist(pos)}>${icon("plus")}Add to playlist</button>
        ${ref ? html`<button role="menuitem" @click=${() => this.viewLinks(ref, "album")}>${icon("album")}View album</button>
          <button role="menuitem" @click=${() => this.viewLinks(ref, "artist")}>${icon("music")}View artist</button>
          <button role="menuitem" @click=${() => this.viewLinks(ref, "radio")}>${icon("radio")}Start Radio</button>` : nothing}
        <button role="menuitem" class="danger" @click=${() => this.run("remove", pos)}>${icon("remove")}Remove</button>
      </div>`;
  }

  render() {
    const m = this.model, g = this.group;
    const total = m?.total ?? 0;
    const cur = g?.queue_position ?? -1;
    const [from, to] = this.range();
    const near: NonNullable<ReturnType<QueueModel["item"]>>[] = [];
    if (m && g && cur >= 0) for (let p = cur; p < to; p++) { const i = m.item(p); if (!i) break; near.push(i); }
    const times = g && cur >= 0 ? startTimes(near, cur, progressAt(g, Date.now()) ?? 0, Date.now()) : new Map<number, Date>();
    // The dragged row stays rendered when it scrolls out of range, so its element (and the pointer capture) survives.
    const shown: number[] = [];
    if (m) for (let p = from; p < to; p++) shown.push(p);
    const lifted = this.reorder?.from;
    if (lifted !== undefined && !shown.includes(lifted)) shown.push(lifted);
    const rows = repeat(shown, (p) => p, (p) => this.row(p, cur, times));
    const inline = this.inline, outside = outsideQueue(g), heading = outside ? "Your queue" : "Queue";
    return html`<div class="sheet" ?open=${this.open} ?inert=${!inline && !this.open}>
      ${inline ? nothing : html`<div class="scrim" @click=${this.close}></div>`}
      <div class="panel glass" role="dialog" aria-modal=${inline ? nothing : "true"} aria-label=${heading}
        @keydown=${(e: KeyboardEvent) => { if (!inline && e.key === "Escape") this.close(); }}>
        <div class="head" @pointerdown=${inline ? nothing : this.headDown} @pointermove=${inline ? nothing : this.headMove}
          @pointerup=${inline ? nothing : this.headUp} @pointercancel=${inline ? nothing : this.headUp}>
          <h2>${heading} ${total ? html`<span class="count num muted">${total}</span>` : nothing}</h2>
          <div class="acts">
          ${total && outside ? html`<button class="glass" data-resume style="min-height:36px;padding:0 var(--s4);border-radius:999px;font-size:13px"
            @click=${() => { if (g) this.actions?.resumeQueue(g.id); }}>Resume</button>` : nothing}
          ${cur > 0 && !outside ? html`<button class="glass" data-played @click=${this.clearPlayed}>Clear played</button>` : nothing}
          ${total ? html`<button class="glass" data-clear @click=${this.clear}>Clear queue</button>` : nothing}
          ${inline ? nothing : html`<button aria-label="Close queue" @click=${this.close}>${icon("chevronDown")}</button>`}
          </div>
        </div>
        <div class="list" @scroll=${() => { this.top = this.list.scrollTop; }}>
          ${total ? html`<div class="spacer" style="height:${total * ROW}px">${rows}</div>`
            : html`<p class="muted" style="padding:var(--s5);text-align:center">${g?.track && !outside
              ? "This music plays from the queue of the app that started it, which Sonos doesn't share. Music added to the Sonos queue shows up here."
              : "The queue is empty."}</p>`}
        </div>
        ${this.menu !== null ? this.menuView(this.menu) : nothing}
      </div>
    </div>`;
  }
}
