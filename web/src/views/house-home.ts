import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, HouseholdState, Scene, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { clock, progressAt, shortDate } from "../progress";
import { type QueueModel, startTimes } from "../queue-model";
import { parts, shared } from "../shared";
import { swipeHandlers } from "../swipe";
import { Ticker } from "../ticker";
import { barSeconds, cover, formatBadges, isTv, liveLabel, noQueue, outsideQueue, playButton, shownTrack } from "./bits";
import { yourQueue, yourQueueStyles } from "./your-queue";
import "./scenes-shelf";
import "./shelf";
import { type HeldOrder, speakerPanel, speakerPanelStyles } from "./speaker-panel";
import "./volume";

/** The card's home in the House dashboard's style: the playing group on a stage at the left, and glass panels at the
 *  right for every speaker (volume as the row's fill, link to join the shown group) and Up next, then the music home
 *  shelves as suggestions below (decision 120). Stacks on a phone. Fires the same events as `re-home`. */
@customElement("re-house-home")
export class HouseHome extends LitElement {
  static styles = [shared, parts, speakerPanelStyles, yourQueueStyles, css`
    :host { display: block; container-type: inline-size; --section-title: 17px; --section-top: 0px; }
    .grid { display: grid; gap: var(--s5); }
    .grid > * { min-width: 0; }
    @container (min-width: 720px) {
      .grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: 32px; align-items: start; }
      .stage { position: sticky; top: var(--s2); width: min(100%, 400px); }
    }
    /* Everything on the stage shares the cover's width, so the controls sit centred under it. */
    .stage { display: grid; gap: 0; width: min(100%, 440px); }
    .stage .coverwrap { width: min(100%, var(--fit)); justify-self: center; }
    /* The cover's largest size that keeps the controls on screen: the card's height (--card-h, set by the panel)
       less the header, the tab bar, the rest of the stage (--rest, measured) and main's padding. */
    :host { --fit: max(160px, var(--card-h, 100dvh) - var(--head-h, 64px) - var(--dock-h, 0px) - var(--rest, 240px) - 40px); }
    @container (max-width: 719px) { .title { font-size: 34px; margin-top: 20px; } }
    .stage .art { width: 100%; aspect-ratio: 1; height: auto; border-radius: var(--r-art);
      box-shadow: var(--shadow-art); --icon: 48px; }
    /* One line, so a long title never pushes the controls down. */
    .title { all: unset; cursor: pointer; display: block; margin: 26px 0 6px; font: 200 44px/1.1 var(--font-display);
      letter-spacing: -.03em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .title:focus-visible { outline: 2px solid var(--fg); outline-offset: 4px; border-radius: 6px; }
    .artist { font: 300 21px/1.25 var(--font-display); color: var(--fg-2); }
    .artist[data-one] { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* One height with or without a bar, so the controls never jump. */
    .timeline { height: 50px; }
    .timeline .live { height: 100%; justify-content: center; }
    .bar { height: 4px; border-radius: 2px; background: var(--track); margin-top: 22px; }
    .bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg); }
    .times { display: flex; justify-content: space-between; margin-top: 8px; font-size: 13px; line-height: 16px; }
    .coverwrap { touch-action: pan-y; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
    .coverwrap img { pointer-events: none; -webkit-user-drag: none; }
    .ctl { display: flex; justify-content: space-between; align-items: center; margin-top: var(--s4); }
    .ctl .mode { width: 44px; height: 44px; border-radius: 50%; --icon: 20px; color: var(--fg-2); }
    .ctl .mode[aria-pressed=true] { color: var(--fg); }
    .round { width: 58px; height: 58px; border-radius: 50%; background: rgb(255 255 255 / .1); }
    .play { box-shadow: none !important; --icon: 30px; }
    .next { all: unset; box-sizing: border-box; cursor: pointer; display: block; width: 100%; text-align: left; }
    .next:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
    .panel { padding: var(--s4) 18px; border-radius: 18px; background: rgb(255 255 255 / .07); box-shadow: none; }
    .row { display: flex; gap: var(--s3); align-items: center; min-height: 48px; }
    .row .at { order: 1; margin-left: auto; text-align: right; font: 300 20px/1 var(--font-display); flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .row .art { width: 36px; height: 36px; --icon: 16px; }
    .row .t { min-width: 0; flex: 1; }
    .row b { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13px; color: var(--fg-2); }
    /* minmax(0, 1fr): the Scenes row's tiles would otherwise widen the column past the screen (it scrolls instead). */
    .side { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s4); min-width: 0; }
    .empty { padding: var(--s5); text-align: center; }
    /* A big household scrolls inside its panel, so Up next and Scenes stay within reach. */
    .rows { max-height: max(300px, calc(var(--card-h, 100dvh) * .5)); overflow-y: auto; scrollbar-width: none; }
    .suggest { margin-top: var(--s5); --section-top: var(--s4); }
  `];

  @property({ attribute: false }) state: HouseholdState | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) queue: QueueModel | null = null;
  @property({ type: Number }) rev = 0;
  @property({ attribute: false }) scenes: Scene[] = [];
  @property({ type: Boolean }) canEdit = true;
  /** The `/music/home` shelves, shown as suggestions under the grid. */
  @property({ attribute: false }) shelves: Shelf[] = [];
  private ro: ResizeObserver | null = null;
  private order: HeldOrder = {};
  constructor() { super(); new Ticker(this, () => this.group?.playback === "playing" && this.isConnected); }

  disconnectedCallback() { super.disconnectedCallback(); this.ro?.disconnect(); this.ro = null; }

  /** --rest: the stage's height without the cover (title, times, controls), which --fit leaves room for. */
  private measureRest = () => {
    const stage = this.shadowRoot?.querySelector<HTMLElement>(".stage");
    const cover = stage?.querySelector<HTMLElement>("[data-cover]");
    if (!stage || !cover) return;
    const rest = Math.round(stage.offsetHeight - cover.offsetHeight);
    if (this.style.getPropertyValue("--rest") !== `${rest}px`) this.style.setProperty("--rest", `${rest}px`);
  };

  protected updated() {
    const stage = this.shadowRoot?.querySelector(".stage");
    if (stage && typeof ResizeObserver !== "undefined" && !this.ro) { this.ro = new ResizeObserver(this.measureRest); this.ro.observe(stage); }
    this.measureRest();
  }

  private emit(type: string, detail?: string) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private coverSwipe = swipeHandlers((dir) => {
    const g = this.group;
    if (!g || g.track?.kind || isTv(g)) return; // a station, an episode or TV stands alone
    if (dir === "left") this.actions?.next(g.id); else this.actions?.previous(g.id);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const out = dir === "left" ? -40 : 40;
    this.shadowRoot?.querySelector<HTMLElement>("[data-cover]")?.animate?.(
      [{ transform: "translateX(0)", opacity: 1 }, { transform: `translateX(${out}px)`, opacity: 0 },
        { transform: `translateX(${-out}px)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1 }],
      { duration: 180, easing: "ease-out" });
  });

  private upNext(g: Group | null, pos: number) {
    const q = this.queue, cur = g?.queue_position;
    if (g && q?.groupId === g.id && outsideQueue(g)) return yourQueue(g, q, this.actions, () => this.emit("queue"));
    if (!g || !q || cur == null || q.groupId !== g.id) return nothing;
    q.ensure(cur, cur + 4);
    const items = [cur, cur + 1, cur + 2, cur + 3].map((p) => q.item(p)).filter((i) => i !== undefined);
    const times = startTimes(items, cur, pos, Date.now());
    const next = items.slice(1);
    if (!next.length) return nothing;
    const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const left = q.total != null ? q.total - cur - 1 : null;
    return html`<button class="next panel glass" aria-label="Open queue" @click=${() => this.emit("queue")}>
      <h3>Up next ${left ? html`<span>${left} ${left === 1 ? "song" : "songs"}</span>` : nothing}</h3>
      ${next.map((i) => html`<div class="row">
        <span class="at mono">${times.get(i.position) ? fmt.format(times.get(i.position)!) : ""}</span>
        ${cover(i.track)}
        <div class="t"><b>${i.track.title}</b><small>${i.track.artist ?? ""}</small></div>
      </div>`)}
    </button>`;
  }

  render() {
    const s = this.state;
    if (!s) return html`<p class="empty muted">Loading speakers…</p>`;
    if (!Object.keys(s.speakers).length) return html`<p class="empty muted">No speakers found yet. They show up here when the server finds them on the network.</p>`;
    const g = this.group;
    const t = shownTrack(g, g?.track);
    const pos = g ? progressAt(g, Date.now()) ?? 0 : 0;
    const dur = barSeconds(g, g?.track);
    const hide = noQueue(g) ? "visibility:hidden" : "";
    return html`<div class="grid">
      <section class="stage" aria-label="Now playing">
        <div class="coverwrap" data-cover @pointerdown=${this.coverSwipe.down} @pointermove=${this.coverSwipe.move}
          @pointerup=${this.coverSwipe.up} @pointercancel=${this.coverSwipe.cancel}>${cover(t, "", isTv(g) ? "tv" : "music")}</div>
        <button class="title" aria-label="Open now playing" @click=${() => this.emit("expand")}>${t?.title ?? "Nothing playing"}</button>
        <div class="artist" ?data-one=${!!t}>${t ? [t.artist, t.album, t.published && shortDate(t.published)].filter(Boolean).join(" · ") : g ? `${g.name} is quiet. Pick something in Search or Library.` : ""}</div>
        ${formatBadges(g)}
        ${g?.track ? html`
          <div class="timeline">${dur ? html`
            <div class="bar"><i style="width:${Math.min(100, (100 * pos) / dur)}%"></i></div>
            <div class="times mono muted"><span>${clock(pos)}</span><span>−${clock(Math.max(0, dur - pos))}</span></div>` : liveLabel(t)}
          </div>
          <div class="ctl">
            <button class="mode" aria-label="Shuffle" style=${hide} aria-pressed=${g.shuffle ? "true" : "false"}
              @click=${() => this.actions?.toggleShuffle(g.id)}>${icon("shuffle")}</button>
            <button class="round" aria-label="Previous" style=${hide} @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>
            ${playButton(g, () => this.actions?.togglePlay(g.id), 72)}
            <button class="round" aria-label="Next" style=${hide} @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>
            <button class="mode" aria-label="Repeat: ${g.repeat}" style=${hide} aria-pressed=${g.repeat !== "off" ? "true" : "false"}
              @click=${() => this.actions?.cycleRepeat(g.id)}>${icon(g.repeat === "one" ? "repeatOne" : "repeat")}</button>
          </div>` : nothing}
      </section>
      <div class="side">
        <section class="panel glass" aria-label="Speakers">
          ${speakerPanel(s, g, this.actions, undefined, this.order)}
        </section>
        ${this.upNext(g, pos)}
        <re-scenes .scenes=${this.scenes} .canEdit=${this.canEdit}></re-scenes>
      </div>
    </div>
    ${this.shelves.length ? html`<section class="suggest" aria-label="Suggestions">
      ${this.shelves.map((sh) => html`<re-shelf .shelf=${sh} .groupId=${g?.id ?? null} .actions=${this.actions}></re-shelf>`)}
    </section>` : nothing}`;
  }
}
