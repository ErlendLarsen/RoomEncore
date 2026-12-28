import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Group, Speaker, Track } from "@roomencore/client";
import type { Actions } from "../actions";
import { artSrc } from "../art";
import { icon } from "../icons";
import { playerMenuItems, type PlayerMenuId } from "../player-menu";
import { clock, progressAt, shortDate } from "../progress";
import type { QueueModel } from "../queue-model";
import { parts, shared } from "../shared";
import { songRef, type ViewLinks } from "../song-ref";
import { Ticker } from "../ticker";
import { classifySwipe } from "../swipe";
import { barSeconds, cover, formatBadges, isTv, liveLabel, noQueue, pct, playButton, shownTrack } from "./bits";
import "./eq-sheet";
import "./player-menu";
import "./sleep-sheet";
import "./volume-panel";

const GAP = 24;

/** Full player, slid up over the app. */
@customElement("re-now-playing")
export class NowPlaying extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .sheet .panel { left: 0; right: 0; width: auto; margin-inline: 0; bottom: 0; border-radius: 0; max-height: none; }
    /* Two screens side by side: the player fills the right one and the app stays visible on the left. */
    @media (horizontal-viewport-segments: 2) { .sheet .panel { left: env(viewport-segment-left 1 0, 50vw); right: 0; } }
    .panel { top: 0; max-height: none; display: flex; flex-direction: column; overflow: hidden auto; overscroll-behavior: contain;
      background: var(--bg); isolation: isolate;
      padding: calc(var(--sa-t) + var(--s2)) calc(var(--sa-r) + var(--s5)) calc(var(--sa-b) + var(--s4)) calc(var(--sa-l) + var(--s5)); }
    /* The blur needs speaker past the edges; clip it so it never makes the panel scrollable. */
    .ambwrap { position: fixed; inset: 0; overflow: hidden; z-index: -1; pointer-events: none; }
    .amb { position: absolute; inset: -80px; filter: blur(50px) saturate(1.3); opacity: .9;
      background: radial-gradient(60% 45% at 50% 30%, rgb(var(--art) / var(--amb-glow, .7)) 0%, rgb(var(--art) / .3) 60%, transparent 100%); }
    .amb img { width: 100%; height: 100%; object-fit: cover; opacity: .55; filter: var(--amb-img); }
    /* House (iPad 6): the same glow without blurring a full-size image every frame. */
    :host([house]) .amb { inset: 0; filter: none; background: radial-gradient(60% 45% at 50% 30%, rgb(var(--art) / .55) 0%, rgb(var(--art) / .15) 60%, transparent 100%); }
    :host([house]) .amb img { display: none; }
    /* The first screen: everything down to the group slider (or the only speaker's). More sliders scroll below it. */
    .fold { flex: 0 0 auto; min-height: 100%; display: flex; flex-direction: column; }
    re-volume-panel[show=speakers] { margin-top: calc(var(--sa-b) + var(--s4)); }
    .top { display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
    .acts { display: flex; }
    .big { width: min(100%, 52vh); aspect-ratio: 1; margin: var(--s4) auto var(--s5); border-radius: var(--r-art);
      box-shadow: var(--shadow-art); --icon: 48px; }
    h2 { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -.01em; line-height: 1.2; }
    .sub { font-size: 17px; margin: 2px 0 var(--s2); }
    .badges { margin: var(--s2) 0 var(--s1); }
    /* One height with or without a bar, so the controls never jump. */
    .timeline { height: 68px; }
    .timeline input[type=range] { margin: var(--s3) 0 var(--s2); }
    .timeline .live { height: 100%; justify-content: center; }
    .times { display: flex; justify-content: space-between; font-size: 11px; line-height: 16px; }
    .ctl { display: flex; justify-content: space-between; align-items: center; margin: var(--s3) 0 var(--s4); --icon: 26px; }
    .ctl .mode { width: 44px; height: 44px; border-radius: 50%; --icon: 20px; color: var(--fg-2); }
    .ctl .mode[aria-pressed=true] { color: var(--fg); }
    .ctl .play { --icon: 28px; }
    .ctl [data-none] { visibility: hidden; }
    /* The deck takes the height the controls leave, and the art is the largest square that fits it, so the controls
       never need a scroll. Below 140px of art the panel scrolls instead. */
    .deck { flex: 1 1 0; min-height: 180px; container-type: size; display: grid; place-items: center;
      overflow-x: clip; overflow-y: visible; margin: 0 calc(-1 * var(--s5)); padding: var(--s4) var(--s5) var(--s5); }
    .rail { position: relative; width: min(100%, 100cqh); margin: 0 auto; touch-action: pan-y; --gap: ${GAP}px;
      transition: transform var(--t-sheet-out) var(--ease-out); }
    .rail[data-drag] { transition: none; }
    @media (prefers-reduced-motion: reduce) { .rail { transition: none; } }
    /* iOS: a touch on the image itself starts a callout or image drag and cancels the swipe */
    .rail { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    .rail img { pointer-events: none; -webkit-user-drag: none; }
    .rail .big { width: 100%; margin: 0; }
    [data-slot=prev], [data-slot=next] { position: absolute; top: 0; width: 100%; }
    [data-slot=prev] { right: calc(100% + var(--gap)); }
    [data-slot=next] { left: calc(100% + var(--gap)); }
    .fold re-volume-panel { margin-top: auto; }
    /* On a wide screen the title, seek bar and controls stay one readable column under the cover instead of spanning the whole width. */
    .fold > :not(.deck):not(.top) { box-sizing: border-box; width: 100%; max-width: 560px; margin-inline: auto; }
    /* A short landscape screen (a phone held sideways, either screen of a foldable) has the width but not the height: the cover takes the left, the title and controls the right, and nothing scrolls. */
    @media (orientation: landscape) and (max-height: 700px) and (min-width: 540px) and (max-width: 1100px) {
      .fold { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); column-gap: var(--s6);
        grid-template-rows: auto 1fr repeat(6, auto) 1fr; } /* the two 1fr rows centre the right column while the cover uses the full height */
      .fold > h2 { grid-row: 3; }
      .fold > .sub { grid-row: 4; }
      .fold > .badges { grid-row: 5; }
      .fold > .timeline { grid-row: 6; }
      .fold > .ctl { grid-row: 7; }
      .fold > re-volume-panel { grid-row: 8; }
      .fold > .top { grid-column: 1 / -1; }
      .fold > .deck { grid-column: 1; grid-row: 2 / -1; align-self: stretch; min-height: 0; margin: 0; padding: var(--s2) var(--s4);
        -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--s4), #000 calc(100% - var(--s4)), transparent); mask-image: linear-gradient(to right, transparent, #000 var(--s4), #000 calc(100% - var(--s4)), transparent); }
      .fold > :not(.deck):not(.top) { grid-column: 2; max-width: none; margin-top: 0; margin-bottom: 0; }
      .fold > .ctl { margin: var(--s2) 0; }
      .fold re-volume-panel { margin-top: 0; }
    }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) actions: Actions | null = null;
  /** Providers that can show a song's album and artist. Empty by default, so the HA cards offer neither. */
  @property({ attribute: false }) links: string[] = [];
  /** The song the "…" menu was opened on: it keeps naming that one when the track changes under it. */
  @state() private menuSong: { title: string; uri: string | null | undefined } | null = null;
  @state() private dragging: number | null = null;
  @property({ attribute: false }) queue: QueueModel | null = null;
  @property({ type: Number }) rev = 0;
  @state() private artDx = 0;
  @state() private sleepOpen = false;
  @state() private menuOpen = false;
  @state() private eqOpen = false;
  @state() private still = false; // no transition: while the finger drives, or when re-centring
  /** The cover we slid to, shown until the speaker reports the new track. */
  @state() private pending: { track: Track; from: string | null | undefined } | null = null;
  private art: { x: number; y: number; t: number; w: number } | null = null;
  private timers: number[] = [];
  constructor() { super(); new Ticker(this, () => this.open && this.group?.playback === "playing"); }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private get songRef() { return songRef({ uri: this.menuSong?.uri }, this.links); }

  private choose(id: PlayerMenuId) {
    const g = this.group;
    this.menuOpen = false;
    if (!g) return;
    if (id === "crossfade") this.actions?.setCrossfade(g.id, !g.crossfade);
    else if (id === "sleep") this.sleepOpen = true;
    else if (id === "eq") this.eqOpen = true;
    else if (id === "album" || id === "artist" || id === "radio") {
      const ref = this.songRef;
      if (ref) this.dispatchEvent(new CustomEvent<ViewLinks>("view-links", { detail: { ref, to: id }, bubbles: true, composed: true }));
    }
    else if (g.queue_position != null)
      this.dispatchEvent(new CustomEvent("playlist-add", { detail: { group_id: g.id, queue_position: g.queue_position }, bubbles: true, composed: true }));
  }

  disconnectedCallback() { super.disconnectedCallback(); this.timers.forEach(clearTimeout); }

  protected willUpdate() {
    // A drag cut short (the bar went away) must not show up on the next track.
    if (this.dragging !== null && !barSeconds(this.group, this.group?.track)) this.dragging = null;
    if (this.pending && this.group?.track?.uri !== this.pending.from) this.pending = null;
  }

  /** A station or a podcast episode stands alone: no covers beside it, no swipe. */
  private get alone() { return !!this.group?.track?.kind || isTv(this.group); }

  private neighbour(offset: number) {
    const g = this.group, q = this.queue, cur = g?.queue_position;
    if (!g || !q || cur == null || q.groupId !== g.id) return undefined;
    return q.item(cur + offset)?.track;
  }

  /** Carousel: the art follows the finger with the neighbouring covers beside it. Past ~a third
   *  of its width (or a flick) it slides the rest of the way and skips; otherwise it snaps back. */
  private artDown = (e: PointerEvent) => {
    if (this.alone) return;
    const el = e.currentTarget as HTMLElement;
    this.art = { x: e.clientX, y: e.clientY, t: e.timeStamp, w: el.getBoundingClientRect().width };
    el.setPointerCapture?.(e.pointerId);
  };
  private artMove = (e: PointerEvent) => {
    if (!this.art) return;
    this.still = true;
    this.artDx = e.clientX - this.art.x;
  };
  private artEnd = () => { this.art = null; this.still = false; this.artDx = 0; };
  private artUp = (e: PointerEvent) => {
    const a = this.art, g = this.group;
    if (!a || !g) return this.artEnd();
    const dx = e.clientX - a.x, dy = e.clientY - a.y;
    const far = Math.abs(dx) >= Math.max(80, a.w * 0.35) && Math.abs(dy) < Math.abs(dx);
    const dir = classifySwipe(dx, dy, e.timeStamp - a.t) ?? (far ? (dx < 0 ? "left" : "right") : null);
    if (!dir) return this.artEnd();
    this.art = null;
    this.still = false;
    this.artDx = (dir === "left" ? -1 : 1) * (a.w + GAP);
    const to = this.neighbour(dir === "left" ? 1 : -1);
    if (to) this.pending = { track: to, from: g.track?.uri };
    if (dir === "left") this.actions?.next(g.id);
    else this.actions?.previous(g.id);
    this.timers.push(window.setTimeout(() => {
      this.still = true; // re-centre on the new cover without sliding back
      this.artDx = 0;
      requestAnimationFrame(() => { this.still = false; });
    }, 260));
    this.timers.push(window.setTimeout(() => { this.pending = null; }, 3000));
  };

  render() {
    const g = this.group;
    const tv = isTv(g);
    const t = shownTrack(g, this.pending?.track ?? g?.track);
    const cur = g?.queue_position;
    if (g && cur != null && this.queue?.groupId === g.id) this.queue.ensure(Math.max(0, cur - 1), cur + 2);
    const dur = barSeconds(g, t);
    const fixed = noQueue(g);
    const pos = this.dragging ?? (g ? progressAt(g, Date.now()) ?? 0 : 0);
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="panel" role="dialog" aria-modal="true" aria-label="Now playing"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="ambwrap"><div class="amb">${t?.art_url ? html`<img src=${artSrc(t.art_url)} alt="" />` : nothing}</div></div>
        <div class="fold">
        <div class="top">
          <button aria-label="Close now playing" @click=${this.close}>${icon("chevronDown")}</button>
          <span class="muted">${g?.name ?? ""}</span>
          <span class="acts">${g ? html`<button data-more aria-label="More for ${t?.title ?? "this track"}"
            @click=${() => { this.menuSong = { title: t?.title ?? "this track", uri: t?.uri }; this.menuOpen = true; }}>${icon("more")}</button>` : nothing}
          <button aria-label="Queue" @click=${() => this.dispatchEvent(new CustomEvent("queue", { bubbles: true, composed: true }))}>${icon("queue")}</button></span>
        </div>
        ${g ? html`
          <div class="deck"><div class="rail" data-rail ?data-drag=${this.still}
            style=${this.artDx ? `transform:translateX(${this.artDx}px)` : ""}
            @pointerdown=${this.artDown} @pointermove=${this.artMove} @pointerup=${this.artUp} @pointercancel=${this.artEnd}>
            ${this.alone ? nothing : html`<div data-slot="prev" aria-hidden="true">${cover(this.pending ? undefined : this.neighbour(-1), "big")}</div>`}
            <div data-slot="cur">${cover(t, "big", tv ? "tv" : "music")}</div>
            ${this.alone ? nothing : html`<div data-slot="next" aria-hidden="true">${cover(this.pending ? undefined : this.neighbour(1), "big")}</div>`}
          </div></div>
          <h2>${t?.title ?? "Nothing playing"}</h2>
          <div class="sub muted">${[t?.artist, t?.album, t?.published && shortDate(t.published)].filter(Boolean).join(" · ")}</div>
          ${formatBadges(g)}
          <div class="timeline">${dur ? html`
            <input type="range" min="0" max=${dur} step="1" .value=${String(Math.floor(pos))} style=${pct(pos, dur)} aria-label="Seek"
              @input=${(e: Event) => { this.dragging = Number((e.target as HTMLInputElement).value); }}
              @change=${(e: Event) => { this.actions?.seek(g.id, Number((e.target as HTMLInputElement).value)); this.dragging = null; }} />
            <div class="times mono muted"><span>${clock(pos)}</span><span>−${clock(dur - pos)}</span></div>` : liveLabel(t)}
          </div>
          <div class="ctl">
            <button class="mode" aria-label="Shuffle" ?data-none=${fixed} aria-pressed=${g.shuffle ? "true" : "false"}
              @click=${() => this.actions?.toggleShuffle(g.id)}>${icon("shuffle")}</button>
            <button aria-label="Previous" ?data-none=${fixed} @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>
            ${playButton(g, () => this.actions?.togglePlay(g.id), 64)}
            <button aria-label="Next" ?data-none=${fixed} @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>
            <button class="mode" aria-label="Repeat: ${g.repeat}" ?data-none=${fixed} aria-pressed=${g.repeat !== "off" ? "true" : "false"}
              @click=${() => this.actions?.cycleRepeat(g.id)}>${icon(g.repeat === "one" ? "repeatOne" : "repeat")}</button>
          </div>
          <re-volume-panel show=${this.speakers.length > 1 ? "group" : nothing} .group=${g} .speakers=${this.speakers} .actions=${this.actions}></re-volume-panel>
        ` : nothing}
        </div>
        ${g ? html`
          ${this.speakers.length > 1 ? html`<re-volume-panel show="speakers" .group=${g} .speakers=${this.speakers} .actions=${this.actions}></re-volume-panel>` : nothing}
          <re-sleep-sheet ?open=${this.sleepOpen} .group=${g} .actions=${this.actions}
            @close=${(e: Event) => { e.stopPropagation(); this.sleepOpen = false; }}></re-sleep-sheet>
          <re-player-menu ?open=${this.menuOpen} .heading=${this.menuSong?.title ?? t?.title ?? "this track"}
            .items=${playerMenuItems(g, this.speakers, Date.now() / 1000, this.songRef)}
            @choose=${(e: CustomEvent<PlayerMenuId>) => { e.stopPropagation(); this.choose(e.detail); }}
            @close=${(e: Event) => { e.stopPropagation(); this.menuOpen = false; }}></re-player-menu>
          <re-eq-sheet ?open=${this.eqOpen} .speakers=${this.speakers} .actions=${this.actions}
            @close=${(e: Event) => { e.stopPropagation(); this.eqOpen = false; }}></re-eq-sheet>
        ` : nothing}
      </div>
    </div>`;
  }
}
