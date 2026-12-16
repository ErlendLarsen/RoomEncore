import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { MediaItem, MusicItem } from "@roomencore/client";
import { artSrc } from "../art";
import { icon } from "../icons";
import { clock, shortDate } from "../progress";
import { parts, shared } from "../shared";
import { classifySwipe } from "../swipe";

const SLOP = 8;
const ARM = 80;

/** Albums and music-service playlists open their track list on tap; Sonos playlists have their own chevron.
 *  A provider item (it has a ref) opens when it is browsable. */
export const opens = (it: MediaItem | MusicItem) => !!it.album_ref
  || ("ref" in it ? it.browsable : it.kind === "album" || (it.kind === "playlist" && it.service !== "Sonos"));

const playable = (it: MediaItem | MusicItem) => "ref" in it ? it.playable : it.queueable;

/** One search result or library item. Tap plays (an album or service playlist opens, and gets its own play button);
 *  swipe right = play next, left = add to queue; ⋯ asks for the menu (a station has no swipe). Events: play, open, next, end, more. */
@customElement("re-media-row")
export class MediaRow extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; position: relative; overflow: hidden; border-radius: var(--r-tile); }
    .under { position: absolute; inset: 0; display: flex; align-items: center; padding: 0 var(--s4); gap: var(--s2);
      font-size: 13px; font-weight: 500; background: var(--track); color: var(--fg-2); opacity: 0;
      transition: background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out); }
    .under[data-dir=left] { justify-content: flex-end; }
    .under[data-dir] { opacity: 1; }
    .under[data-armed] { background: rgb(var(--art)); color: #fff; }
    .row { position: relative; display: flex; align-items: center; gap: var(--s3); min-height: 60px; padding-left: var(--s2);
      touch-action: pan-y; user-select: none; -webkit-user-select: none; background: transparent;
      transition: transform var(--t-state) var(--ease-out); }
    .row[data-drag] { background: var(--bg); }
    .main { flex: 1; min-width: 0; justify-content: flex-start; gap: var(--s3); text-align: left; transform: none !important; }
    .art { width: 48px; height: 48px; --icon: 20px; }
    .t { flex: 1; min-width: 0; }
    .t b, .t span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .t .desc { font-size: 13px; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .t b { font-weight: 500; font-size: 17px; }
    .t span { font-size: 13px; }
    .more, .go { --icon: 20px; color: var(--fg-2); }
    /* A folder's ⋯ holds only pin rows: a host that offers none sets --folder-more: none. */
    .more.folder { display: var(--folder-more, inline-flex); }
    @media (prefers-reduced-motion: reduce) { .row { transition: none; } }
  `];

  @property({ attribute: false }) item!: MediaItem | MusicItem;
  /** False hides swipe and the queue actions, for contexts that can't add to a queue. */
  @property({ type: Boolean, attribute: "actions-allowed" }) actionsAllowed = true;
  private x0 = 0; private y0 = 0; private t0 = 0; private dx = 0;
  private down = false; private swiping = false; private swallow = false;

  private get swipeable() { return this.actionsAllowed && playable(this.item) && this.item.kind !== "station"; }
  /** An artist can't play, but can be saved; a folder can be added to Home. */
  private get hasMenu() { return !("ref" in this.item) || this.item.playable || this.item.kind === "artist" || this.item.kind === "shelf"; }
  private emit(name: string) { this.dispatchEvent(new CustomEvent(name, { detail: this.item, bubbles: true, composed: true })); }

  private onDown(e: PointerEvent) {
    if (e.button !== 0 || !this.swipeable || (e.target as HTMLElement).closest(".more, .go")) return;
    this.x0 = e.clientX; this.y0 = e.clientY; this.t0 = e.timeStamp; this.dx = 0;
    this.down = true; this.swiping = false; this.swallow = false;
  }

  private onMove(e: PointerEvent) {
    if (!this.down) return;
    const dx = e.clientX - this.x0, dy = e.clientY - this.y0;
    if (!this.swiping) {
      if (Math.hypot(dx, dy) <= SLOP) return;
      if (Math.abs(dy) >= Math.abs(dx)) { this.down = false; return; } // a scroll, not a swipe
      this.swiping = this.swallow = true;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    this.dx = dx;
    const row = e.currentTarget as HTMLElement;
    const under = this.renderRoot.querySelector<HTMLElement>(".under")!;
    const dir = dx > 0 ? "right" : "left";
    under.dataset.dir = dir;
    under.querySelector("span")!.textContent = dir === "right" ? "Play next" : "Add to queue";
    under.toggleAttribute("data-armed", Math.abs(dx) >= ARM);
    row.toggleAttribute("data-drag", true);
    row.style.transition = "none";
    row.style.transform = `translateX(${dx}px)`;
  }

  private onUp(e: PointerEvent) {
    if (!this.down) return;
    this.down = false;
    if (!this.swiping) return;
    const row = e.currentTarget as HTMLElement;
    const swipe = e.type === "pointercancel" ? null : classifySwipe(this.dx, e.clientY - this.y0, e.timeStamp - this.t0);
    row.style.transition = ""; row.style.transform = ""; row.removeAttribute("data-drag");
    const under = this.renderRoot.querySelector<HTMLElement>(".under")!;
    delete under.dataset.dir; under.removeAttribute("data-armed");
    if (swipe) this.emit(swipe === "right" ? "next" : "end");
  }

  private tap() {
    if (this.swallow) return void (this.swallow = false);
    this.emit(opens(this.item) ? "open" : "play");
  }

  private redate = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); window.addEventListener("roomencore-dates", this.redate); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener("roomencore-dates", this.redate); }

  render() {
    const it = this.item;
    const line = [it.subtitle, "published" in it && it.published ? shortDate(it.published) : null, "duration_s" in it && it.duration_s ? clock(it.duration_s) : null].filter(Boolean).join(" · ");
    return html`<div class="under"><span></span></div>
      <div class="row" @pointerdown=${this.onDown} @pointermove=${this.onMove} @pointerup=${this.onUp} @pointercancel=${this.onUp}>
        <button class="main" aria-label="${opens(it) ? "Open" : "Play"} ${it.title}" @click=${this.tap}>
          <div class="art">${icon(it.kind === "album" ? "album" : "music")}${it.art_url
            ? html`<img src=${artSrc(it.art_url)} alt="" loading="lazy" @error=${(e: Event) => (e.target as HTMLElement).remove()} />` : nothing}</div>
          <div class="t"><b>${it.title}</b>${line ? html`<span class="muted">${line}</span>` : nothing}
            ${"description" in it && it.description ? html`<span class="desc muted">${it.description}</span>` : nothing}</div>
        </button>
        ${opens(it) && playable(it)
          ? html`<button class="go" aria-label="Play ${it.title}" @click=${() => this.emit("play")}>${icon("play")}</button>` : nothing}
        ${this.hasMenu
          ? html`<button class="more ${it.kind === "shelf" ? "folder" : ""}" aria-label="More for ${it.title}" @click=${() => this.emit("more")}>${icon("more")}</button>` : nothing}
      </div>`;
  }
}
