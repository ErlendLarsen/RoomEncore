import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Group, Room } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { clock, progressAt } from "../progress";
import { parts, shared } from "../shared";
import { Ticker } from "../ticker";
import { classifySwipe } from "../swipe";
import { cover, pct, playButton } from "./bits";
import "./volume-panel";

/** Full player, slid up over the app. */
@customElement("re-now-playing")
export class NowPlaying extends LitElement {
  static styles = [shared, parts, css`
    .panel { top: 0; display: flex; flex-direction: column; overflow: auto; background: var(--bg); isolation: isolate;
      padding: calc(env(safe-area-inset-top) + var(--s2)) var(--s5) calc(env(safe-area-inset-bottom) + var(--s4)); }
    .amb { position: absolute; inset: -80px; z-index: -1; filter: blur(50px) saturate(1.3); opacity: .9;
      background: radial-gradient(60% 45% at 50% 30%, rgb(var(--art)) 0%, rgb(var(--art) / .3) 60%, transparent 100%); }
    .amb img { width: 100%; height: 100%; object-fit: cover; opacity: .55; }
    .top { display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
    .big { width: min(100%, 52vh); aspect-ratio: 1; margin: var(--s4) auto var(--s5); border-radius: var(--r-art);
      box-shadow: var(--shadow-art); --icon: 48px; }
    h2 { margin: 0; font-size: 26px; font-weight: 500; letter-spacing: -.02em; line-height: 1.1; }
    .sub { font-size: 15px; margin-top: 2px; }
    .times { display: flex; justify-content: space-between; font-size: 11px; margin-top: -4px; }
    .ctl { display: flex; justify-content: space-between; align-items: center; margin: var(--s3) 0 var(--s4); --icon: 26px; }
    .ctl .mode { --icon: 20px; color: var(--fg-2); }
    .ctl .mode[aria-pressed=true] { color: var(--fg); }
    .ctl .play { --icon: 28px; }
    [data-art] { touch-action: pan-y; transition: transform var(--t-state) var(--ease-out); }
    [data-art][data-drag] { transition: none; }
    re-volume-panel { margin-top: auto; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) rooms: Room[] = [];
  @property({ attribute: false }) actions: Actions | null = null;
  @state() private dragging: number | null = null;
  @state() private artDx: number | null = null;
  private art: { x: number; y: number; t: number } | null = null;
  constructor() { super(); new Ticker(this); }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  /** Swipe the art: left skips ahead, right goes back. The art follows the finger, then settles. */
  private artDown = (e: PointerEvent) => {
    this.art = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  private artMove = (e: PointerEvent) => {
    if (this.art) this.artDx = e.clientX - this.art.x;
  };
  private artUp = (e: PointerEvent) => {
    const a = this.art, g = this.group;
    this.art = null;
    this.artDx = null;
    if (!a || !g) return;
    const swipe = classifySwipe(e.clientX - a.x, e.clientY - a.y, e.timeStamp - a.t);
    if (swipe === "left") this.actions?.next(g.id);
    else if (swipe === "right") this.actions?.previous(g.id);
  };

  render() {
    const g = this.group;
    const t = g?.track;
    const dur = t?.duration_s ?? 0;
    const pos = this.dragging ?? (g ? progressAt(g, Date.now()) ?? 0 : 0);
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="panel" role="dialog" aria-modal="true" aria-label="Now playing"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="amb">${t?.art_url ? html`<img src=${t.art_url} alt="" />` : nothing}</div>
        <div class="top">
          <button aria-label="Close now playing" @click=${this.close}>${icon("chevronDown")}</button>
          <span class="muted">${g?.name ?? ""}</span>
          <button aria-label="Queue" @click=${() => this.dispatchEvent(new CustomEvent("queue", { bubbles: true, composed: true }))}>${icon("queue")}</button>
        </div>
        ${g ? html`
          <div data-art ?data-drag=${this.artDx !== null} style=${this.artDx ? `transform:translateX(${this.artDx}px)` : ""}
            @pointerdown=${this.artDown} @pointermove=${this.artMove} @pointerup=${this.artUp}
            @pointercancel=${() => { this.art = null; this.artDx = null; }}>${cover(t, "big")}</div>
          <h2>${t?.title ?? "Nothing playing"}</h2>
          <div class="sub muted">${[t?.artist, t?.album].filter(Boolean).join(" · ")}</div>
          <input type="range" min="0" max=${dur} step="1" .value=${String(Math.floor(pos))} style=${pct(pos, dur)}
            aria-label="Seek" ?disabled=${!dur}
            @input=${(e: Event) => { this.dragging = Number((e.target as HTMLInputElement).value); }}
            @change=${(e: Event) => { this.actions?.seek(g.id, Number((e.target as HTMLInputElement).value)); this.dragging = null; }} />
          <div class="times mono muted"><span>${clock(pos)}</span><span>−${clock(dur - pos)}</span></div>
          <div class="ctl">
            <button class="mode" aria-label="Shuffle" aria-pressed=${g.shuffle ? "true" : "false"}
              @click=${() => this.actions?.toggleShuffle(g.id)}>${icon("shuffle")}</button>
            <button aria-label="Previous" @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>
            ${playButton(g, () => this.actions?.togglePlay(g.id), 64)}
            <button aria-label="Next" @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>
            <button class="mode" aria-label="Repeat: ${g.repeat}" aria-pressed=${g.repeat !== "off" ? "true" : "false"}
              @click=${() => this.actions?.cycleRepeat(g.id)}>${icon(g.repeat === "one" ? "repeatOne" : "repeat")}</button>
          </div>
          <re-volume-panel .group=${g} .rooms=${this.rooms} .actions=${this.actions}></re-volume-panel>
        ` : nothing}
      </div>
    </div>`;
  }
}
