import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, HouseholdState, Speaker, Scene, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { groupRequest } from "../grouping";
import { icon } from "../icons";
import { clock, progressAt } from "../progress";
import { type QueueModel, startTimes } from "../queue-model";
import { parts, shared } from "../shared";
import { swipeHandlers } from "../swipe";
import { Ticker } from "../ticker";
import { cover, formatBadges, isTv, playButton, shownTrack } from "./bits";
import "./scenes-shelf";
import "./shelf";
import "./volume";

/** The card's home in the House dashboard's style: the playing group on a stage at the left, and glass panels at the
 *  right for every speaker (volume as the row's fill, link to join the shown group) and Up next, then the music home
 *  shelves as suggestions below (decision 120). Stacks on a phone. Fires the same events as `re-home`. */
@customElement("re-house-home")
export class HouseHome extends LitElement {
  static styles = [shared, parts, css`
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
    .bar { height: 4px; border-radius: 2px; background: var(--track); margin-top: 22px; }
    .bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg); }
    .times { display: flex; justify-content: space-between; margin-top: 8px; font-size: 13px; }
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
    h3 { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 var(--s3);
      font: 600 17px/1.2 var(--font); letter-spacing: -.01em; }
    h3 span { font-size: 13px; font-weight: 600; color: var(--fg-2); }
    .spk { position: relative; height: 58px; border-radius: 14px; background: rgb(255 255 255 / .06); margin-bottom: var(--s2);
      overflow: hidden; display: flex; align-items: center; gap: 10px; padding: 0 var(--s3) 0 var(--s2); }
    .spk { --fill: rgb(255 255 255 / .16); }
    .spk[data-in] { --fill: rgb(201 141 107 / .34); }
    .spk[data-off] { opacity: .5; }
    .spk re-volume { position: absolute; inset: 0; z-index: 0; border-radius: inherit; }
    .spk re-volume[disabled] { opacity: 1; }
    .spk .lk { position: relative; z-index: 1; width: 44px; height: 44px; border-radius: 50%; --icon: 18px; }
    .spk .lk i { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: rgb(0 0 0 / .25); }
    .spk .lk[aria-pressed=true] i { background: var(--fg); color: var(--bg); }
    .spk .who { position: relative; z-index: 1; pointer-events: none; min-width: 0; display: flex; gap: var(--s2); align-items: baseline; }
    .spk .who b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .spk .who small { font-size: 13px; color: var(--fg-2); white-space: nowrap; }
    .spk .v { position: relative; z-index: 1; pointer-events: none; margin-left: auto; font: 200 24px/1 var(--font-display); }
    .all { display: flex; align-items: center; gap: var(--s3); font-size: 13px; color: var(--fg-2); margin-top: var(--s1); }
    .all re-volume { flex: 1; height: 28px; border-radius: 14px; background: var(--track); --fill: var(--fg-2); }
    .row { display: flex; gap: var(--s3); align-items: center; min-height: 48px; }
    .row .at { order: 1; margin-left: auto; text-align: right; font: 300 20px/1 var(--font-display); flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .row .art { width: 36px; height: 36px; --icon: 16px; }
    .row .t { min-width: 0; flex: 1; }
    .row b { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row small { font-size: 13px; color: var(--fg-2); }
    /* minmax(0, 1fr): the Scenes row's tiles would otherwise widen the column past the screen (it scrolls instead). */
    .side { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s4); min-width: 0; }
    .empty { padding: var(--s5); text-align: center; }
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

  /** Join or leave the shown group: the same request the group sheet sends for that tick. */
  private toggleIn(r: Speaker) {
    const s = this.state, g = this.group;
    if (!s || !g) return;
    const ticked = g.member_ids.includes(r.id) ? g.member_ids.filter((id) => id !== r.id) : [...g.member_ids, r.id];
    const req = groupRequest(g, ticked, s);
    if (req) this.actions?.regroup(req);
  }

  private speaker(r: Speaker) {
    const s = this.state!, g = this.group;
    const own = s.groups[r.group_id];
    const inShown = !!g && g.member_ids.includes(r.id);
    const status = !r.available ? "Offline" : own && own.id !== g?.id && own.playback === "playing" ? (own.track?.title ?? "Playing") : "";
    return html`<div class="spk" ?data-in=${inShown} ?data-off=${!r.available}>
      <re-volume .value=${r.volume} label="Volume for ${r.name}" ?disabled=${!r.available}
        @volume=${(e: CustomEvent<number>) => this.actions?.setSpeakerVolume(r.id, e.detail)}></re-volume>
      ${g ? html`<button class="lk" aria-pressed=${inShown ? "true" : "false"} ?disabled=${!r.available || (inShown && g.member_ids.length === 1)}
        aria-label="${inShown ? "Remove" : "Add"} ${r.name} ${inShown ? "from" : "to"} ${g.name}"
        @click=${() => this.toggleIn(r)}><i>${icon("link")}</i></button>` : nothing}
      <span class="who"><b>${r.name}</b>${status ? html`<small>${status}</small>` : nothing}</span>
      <span class="v num" aria-hidden="true">${r.volume}</span>
    </div>`;
  }

  private coverSwipe = swipeHandlers((dir) => {
    const g = this.group;
    if (!g) return;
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
    const speakers = Object.values(s.speakers).sort((a, b) => a.name.localeCompare(b.name));
    if (!speakers.length) return html`<p class="empty muted">No speakers found yet. They show up here when the server finds them on the network.</p>`;
    const g = this.group;
    const t = shownTrack(g, g?.track);
    const pos = g ? progressAt(g, Date.now()) ?? 0 : 0;
    const dur = g?.track?.duration_s ?? 0;
    const playing = speakers.filter((r) => s.groups[r.group_id]?.playback === "playing").length;
    return html`<div class="grid">
      <section class="stage" aria-label="Now playing">
        <div class="coverwrap" data-cover @pointerdown=${this.coverSwipe.down} @pointermove=${this.coverSwipe.move}
          @pointerup=${this.coverSwipe.up} @pointercancel=${this.coverSwipe.cancel}>${cover(t, "", isTv(g) ? "tv" : "music")}</div>
        <button class="title" aria-label="Open now playing" @click=${() => this.emit("expand")}>${t?.title ?? "Nothing playing"}</button>
        <div class="artist" ?data-one=${!!t}>${t ? [t.artist, t.album].filter(Boolean).join(" · ") : g ? `${g.name} is quiet. Pick something in Search or Library.` : ""}</div>
        ${formatBadges(g)}
        ${g?.track ? html`
          <div class="bar"><i style="width:${dur ? Math.min(100, (100 * pos) / dur) : 0}%"></i></div>
          <div class="times mono muted"><span>${clock(pos)}</span><span>${dur ? `−${clock(Math.max(0, dur - pos))}` : ""}</span></div>
          <div class="ctl">
            <button class="mode" aria-label="Shuffle" aria-pressed=${g.shuffle ? "true" : "false"}
              @click=${() => this.actions?.toggleShuffle(g.id)}>${icon("shuffle")}</button>
            <button class="round" aria-label="Previous" @click=${() => this.actions?.previous(g.id)}>${icon("prev")}</button>
            ${playButton(g, () => this.actions?.togglePlay(g.id), 72)}
            <button class="round" aria-label="Next" @click=${() => this.actions?.next(g.id)}>${icon("next")}</button>
            <button class="mode" aria-label="Repeat: ${g.repeat}" aria-pressed=${g.repeat !== "off" ? "true" : "false"}
              @click=${() => this.actions?.cycleRepeat(g.id)}>${icon(g.repeat === "one" ? "repeatOne" : "repeat")}</button>
          </div>` : nothing}
      </section>
      <div class="side">
        <section class="panel glass" aria-label="Speakers">
          <h3>Speakers <span>${playing} of ${speakers.length} playing</span></h3>
          ${speakers.map((r) => this.speaker(r))}
          ${g && g.member_ids.length > 1 ? html`<div class="all">All
            <re-volume .value=${g.volume} label="Volume for ${g.name}"
              @volume=${(e: CustomEvent<number>) => this.actions?.setGroupVolume(g.id, e.detail)}></re-volume>
            <span class="num">${g.volume}</span></div>` : nothing}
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
