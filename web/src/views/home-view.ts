import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { Group, HouseholdState, Speaker, Scene, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { tileGroupAction } from "../grouping";
import { icon } from "../icons";
import { progressAt } from "../progress";
import { type QueueModel, startTimes } from "../queue-model";
import { parts, shared } from "../shared";
import { Ticker } from "../ticker";
import { barSeconds, cover, liveLabel, outsideQueue, pct, playButton, shownTrack } from "./bits";
import { yourQueue, yourQueueStyles } from "./your-queue";
import { type HeldOrder, sortedSpeakers } from "./speaker-panel";
import "./https-link";
import "./row-group";
import "./scenes-shelf";
import "./shelf";

/** The dashboard: what's playing, then every speaker with its volume, on one screen. */
@customElement("re-home")
export class HomeView extends LitElement {
  static styles = [shared, parts, yourQueueStyles, css`
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); }
    .now { display: flex; gap: var(--s3); align-items: center; padding: var(--s3); width: 100%; box-sizing: border-box;
      text-align: left; justify-content: flex-start; }
    .now .art { width: 64px; height: 64px; box-shadow: 0 8px 18px -6px rgb(0 0 0 / .5); }
    .t { flex: 1; min-width: 0; }
    .t b { font-weight: 600; font-size: 17px; }
    .t .s { font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .chip { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--track); white-space: nowrap; }
    .bar { height: 3px; border-radius: 2px; background: var(--track); margin-top: var(--s2); }
    .live { margin-top: var(--s1); }
    .bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg); }
    h2 { margin: var(--s4) 0 0; font-size: 20px; font-weight: 600; letter-spacing: -.01em; }
    .speakers { container-type: inline-size; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr)); gap: var(--s2); }
    .tile { padding: var(--s1) var(--s3) var(--s2); border-radius: var(--r-tile); display: grid; gap: 0; min-width: 0; }
    /* The tint lies over the glass, so the text keeps its contrast in light mode too. */
    .tile[data-here] { background: linear-gradient(rgb(var(--art) / .32), rgb(var(--art) / .32)), var(--glass); }
    /* Two columns: a lone last speaker fills its row instead of leaving a hole. */
    @container (max-width: 465px) { .tile:last-child:nth-child(odd) { grid-column: 1 / -1; } }
    .tile[data-off] { opacity: .5; }
    .name { all: unset; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: var(--s2);
      font-size: 17px; font-weight: 500; min-height: 44px; --icon: 16px; }
    .name:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; border-radius: 6px; }
    .state { font-size: 13px; font-weight: 400; }
    .lk { display: flex; }
    .gb { all: unset; cursor: pointer; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; --icon: 18px; }
    .gb:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
    .gb[disabled] { opacity: .4; cursor: default; }
    .vol { display: grid; grid-template-columns: 1fr 26px; align-items: center; gap: var(--s2); min-height: 44px; }
    .vol:has(.gb) { grid-template-columns: 1fr 26px auto; }
    .vol .n { font-size: 13px; text-align: right; }
    .empty { padding: var(--s5); text-align: center; }
    .next { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; padding: var(--s1) var(--s3); width: 100%; box-sizing: border-box; text-align: left; }
    .next > div { display: flex; align-items: center; gap: var(--s3); min-height: 48px; }
    .next .art { width: 36px; height: 36px; --icon: 16px; }
    .next .t b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .next .at { font-size: 11px; }
    .edit { margin: calc(var(--s5) - var(--s3)) 0 0; }
    :host([panes]) .edit { margin-top: calc(var(--s6) - var(--s3)); }
  `];

  @property({ attribute: false }) state: HouseholdState | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  /** The now-playing card; off whenever a mini player already shows the track. */
  @property({ type: Boolean, reflect: true }) nowCard = true;
  /** Split/wide Home pane: wider gaps between sections. */
  @property({ type: Boolean, reflect: true }) panes = false;
  @property({ attribute: false }) queue: QueueModel | null = null;
  @property({ type: Number }) rev = 0;
  @property({ attribute: false }) scenes: Scene[] = [];
  @property({ type: Boolean }) canEdit = true;
  /** Offer the Edit Home row (off in the HA card, which has no Settings). */
  @property({ type: Boolean }) editable = false;
  /** Music shelves from the connected accounts, shown under the speaker content. */
  @property({ attribute: false }) shelves: Shelf[] = [];
  /** The server's https address; null in the HA card, so it shows no link. */
  @property({ attribute: false }) httpsUrl: string | null = null;
  constructor() { super(); new Ticker(this, () => this.group?.playback === "playing" && this.isConnected); }

  private order: HeldOrder = {};

  /** One group change at a time across all tiles, so regroup and ungroup calls never overlap. */
  @state() private busy = false;

  private async toggleGroup(id: string) {
    if (this.busy || this.actions?.groupPending?.()) return;
    this.busy = true;
    try { await this.actions?.toggleGroup(id); }
    finally { this.busy = false; }
  }

  private groupButton(r: Speaker) {
    const act = tileGroupAction(this.group, r.id, this.state!);
    if (!act) return nothing;
    const label = act.kind === "link" ? `Add ${r.name} to group` : `Remove ${r.name} from group`;
    return html`<button class="gb" aria-label=${label} ?disabled=${this.busy || !!this.actions?.groupPending?.()}
      @click=${() => void this.toggleGroup(r.id)}>${icon(act.kind === "link" ? "plus" : "close")}</button>`;
  }

  private emit(type: string, detail?: string) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private tile(r: Speaker) {
    const s = this.state!;
    const g = s.groups[r.group_id];
    const grouped = (g?.member_ids.length ?? 0) > 1;
    // Only what needs attention gets a word; a speaker that is not playing is simply quiet.
    const status = !r.available ? "offline" : "";
    return html`<div class="tile glass" ?data-here=${r.group_id === this.group?.id} ?data-off=${!r.available}>
      <button class="name" @click=${() => this.emit("select", r.group_id)} aria-label="Show ${r.name}">
        <span>${r.name}</span>
        <span class="state muted" style="display:flex;gap:4px;align-items:center">${status}${grouped ? html`<span class="lk" aria-label="Grouped">${icon("link")}</span>` : nothing}</span>
      </button>
      <div class="vol">
        <input type="range" min="0" max="100" .value=${String(r.volume)} style=${pct(r.volume, 100)}
          aria-label="Volume for ${r.name}" ?disabled=${!r.available}
          @input=${(e: Event) => this.actions?.setSpeakerVolume(r.id, Number((e.target as HTMLInputElement).value))} />
        <span class="n num">${r.volume}</span>
        ${this.groupButton(r)}
      </div>
    </div>`;
  }

  /** The next two tracks with when they start; tap for the whole queue. */
  private upNext(g: Group | null, pos: number) {
    const q = this.queue, cur = g?.queue_position;
    if (g && q?.groupId === g.id && outsideQueue(g)) return yourQueue(g, q, this.actions, () => this.emit("queue"));
    if (!g || !q || cur == null || q.groupId !== g.id) return nothing;
    q.ensure(cur, cur + 3);
    const items = [cur, cur + 1, cur + 2].map((p) => q.item(p)).filter((i) => i !== undefined);
    const times = startTimes(items, cur, pos, Date.now());
    const next = items.slice(1);
    if (!next.length) return nothing;
    const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
    return html`<h2>Up next</h2>
      <button class="next glass" aria-label="Open queue" @click=${() => this.emit("queue")}>
        ${next.map((i) => html`<div>${cover(i.track)}
          <div class="t"><b>${i.track.title}</b><div class="s muted">${i.track.artist ?? ""}</div></div>
          ${times.get(i.position) ? html`<span class="at mono muted">${fmt.format(times.get(i.position)!)}</span>` : nothing}
        </div>`)}
      </button>`;
  }

  private editHome() {
    if (!this.editable || !this.canEdit) return nothing;
    return html`<re-row-group class="edit">${this.scenes.length ? nothing : html`<re-row label="New scene" chevron data-new-scene
        @click=${() => this.emit("new-scene")}></re-row>`}<re-row label="Edit Home" chevron data-edit-home
      @click=${() => this.emit("edit-home")}></re-row></re-row-group>`;
  }

  render() {
    const s = this.state;
    if (!s) return html`<p class="empty muted">Loading speakers…</p>`;
    const speakers = sortedSpeakers(s, this.group, this.order);
    if (!speakers.length) return html`<p class="empty muted">No speakers found yet. They show up here when the server finds them on the network.</p>${this.editHome()}`;
    const g = this.group;
    const pos = g ? progressAt(g, Date.now()) ?? 0 : 0;
    const t = shownTrack(g, g?.track);
    const dur = barSeconds(g, g?.track);
    return html`
      <re-https-link .url=${this.httpsUrl}></re-https-link>
      ${g && this.nowCard ? html`<button class="now glass" @click=${() => this.emit("expand")} aria-label="Open now playing">
        ${cover(t)}
        <div class="t">
          <div style="display:flex;gap:var(--s2);align-items:center"><b>${t?.title ?? "Nothing playing"}</b>
            <span class="chip">${g.name}</span></div>
          <div class="s muted">${t ? t.artist ?? "" : "Pick something from Music or Search"}</div>
          ${dur ? html`<div class="bar"><i style="width:${(100 * pos) / dur}%"></i></div>` : liveLabel(t)}
        </div>
        ${g.track ? playButton(g, () => this.actions?.togglePlay(g.id), 44) : nothing}
      </button>` : nothing}
      ${!this.scenes.length && this.editable && this.canEdit ? nothing // New scene is then a row beside Edit Home
        : html`<re-scenes .scenes=${this.scenes} .canEdit=${this.canEdit}></re-scenes>`}
      <h2>Speakers</h2>
      <div class="speakers">${repeat(speakers, (r) => r.id, (r) => this.tile(r))}</div>
      ${this.upNext(g, pos)}
      ${this.shelves.map((sh) => html`<re-shelf .shelf=${sh} .groupId=${g?.id ?? null} .actions=${this.actions}></re-shelf>`)}
      ${this.editHome()}`;
  }
}
