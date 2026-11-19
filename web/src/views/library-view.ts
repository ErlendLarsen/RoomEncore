import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MediaItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { shared } from "../shared";
import "./media-row";

type Seg = "favorites" | "playlists";
const KEY = "roomencore.library.seg";
const SEGS: Array<[Seg, string]> = [["favorites", "Favourites"], ["playlists", "Playlists"]];
const EMPTY: Record<Seg, string> = { favorites: "No favourites yet.", playlists: "No playlists yet." };

function savedSeg(): Seg {
  try { return localStorage.getItem(KEY) === "playlists" ? "playlists" : "favorites"; } catch { return "favorites"; }
}

/** The Library tab: Music services row, a Favourites | Playlists switch, and rows. Fires `toast`, `services`, `open` (a
 *  playlist's chevron) and `more`. Tapping a row plays it now. */
@customElement("re-library")
export class LibraryView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    .services { width: 100%; justify-content: space-between; min-height: 52px; padding: 0 var(--s2); font-size: 17px; font-weight: 500;
      border-radius: var(--r-tile); --icon: 20px; }
    .services span { display: flex; align-items: center; gap: var(--s3); }
    .go { color: var(--fg-2); }
    .go svg, .chev svg { transform: rotate(180deg); }
    .seg { display: flex; padding: 2px; margin: var(--s2) 0 var(--s3); border-radius: 10px; background: var(--track); }
    .seg button { flex: 1; min-height: 44px; border-radius: 8px; font-size: 15px; font-weight: 500; color: var(--fg-2);
      transition: background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out), transform var(--t-press) var(--ease-out); }
    .seg button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    .item { display: flex; align-items: center; }
    .item re-media-row { flex: 1; min-width: 0; }
    .chev { color: var(--fg-2); --icon: 20px; }
    .note { margin: var(--s4) 0 var(--s2); font-size: 15px; text-align: center; }
    .retry { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .fail { text-align: center; }
  `];

  @property({ attribute: false }) api: Pick<ApiClient, "favorites" | "playlists"> | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** Bumped by the owner after a service is linked. */
  @property({ type: Number }) rev = 0;
  @state() private seg: Seg = savedSeg();
  @state() private lists: Partial<Record<Seg, MediaItem[]>> = {};
  @state() private failed: Partial<Record<Seg, boolean>> = {};
  private asked = new Set<Seg>();

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("rev") && changed.get("rev") !== undefined) this.asked.clear();
    void this.load(this.seg);
  }

  private async load(seg: Seg) {
    if (this.asked.has(seg) || !this.api) return;
    this.asked.add(seg);
    try {
      const items = await (seg === "favorites" ? this.api.favorites() : this.api.playlists());
      this.lists = { ...this.lists, [seg]: items }; this.failed = { ...this.failed, [seg]: false };
    } catch {
      this.failed = { ...this.failed, [seg]: true };
    }
  }

  private pick(seg: Seg) {
    this.seg = seg;
    try { localStorage.setItem(KEY, seg); } catch { /* private mode: not remembered */ }
  }

  private retry() { this.asked.delete(this.seg); this.failed = { ...this.failed, [this.seg]: false }; void this.load(this.seg); }

  private fire(name: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true })); }

  private add(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.fire("toast", "Choose a room first");
    this.fire("toast", this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode,
      () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  private row(it: MediaItem) {
    const row = html`<re-media-row .item=${it} @play=${(e: Event) => this.add(e, "play_now")}
      @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`;
    return it.kind === "playlist"
      ? html`<div class="item">${row}<button class="chev" aria-label="Open ${it.title}" @click=${() => this.fire("open", it)}>${icon("chevronLeft")}</button></div>`
      : row;
  }

  render() {
    const items = this.lists[this.seg];
    return html`<button class="services" @click=${() => this.fire("services")}><span>${icon("link")}Music services</span>
        <span class="go">${icon("chevronLeft")}</span></button>
      <div class="seg" role="group" aria-label="Library">
        ${SEGS.map(([s, label]) => html`<button aria-pressed=${this.seg === s ? "true" : "false"} @click=${() => this.pick(s)}>${label}</button>`)}
      </div>
      ${this.failed[this.seg]
        ? html`<div class="fail"><p class="note muted">Couldn't load this list.</p><button class="retry" @click=${() => this.retry()}>Try again</button></div>`
        : items && !items.length ? html`<p class="note muted">${EMPTY[this.seg]}</p>`
        : items ? items.map((it) => this.row(it)) : nothing}`;
  }
}
