import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MediaItem, MusicItem, MusicProvider, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { shared } from "../shared";
import "./media-row";
import "./playlist-grid";
import "./shelf";

type Seg = "favorites" | "playlists";
const KEY = "roomencore.library.seg";
const SEGS: Array<[Seg, string]> = [["favorites", "Favourites"], ["playlists", "Playlists"]];
const EMPTY: Record<Seg, string> = { favorites: "No favourites yet.", playlists: "No playlists yet." };

function savedSeg(): Seg {
  try { return localStorage.getItem(KEY) === "playlists" ? "playlists" : "favorites"; } catch { return "favorites"; }
}

const SONOS = "sonos";
/** The first tab: every service's suggestions, then the Sonos favourites and playlists (which span services). */
const ALL = "all";
/** Library kind labels; `tracks` is Spotify's saved tracks on both backends. */
const KIND_LABEL: Record<string, string> = { tracks: "Liked songs" };
const cap = (k: string) => KIND_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

/** The Library tab: Music services row, an All tab then a tab per connected library provider, suggestion shelves, a kind switch, and rows.
 *  Fires `toast`, `services`, `open` (a playlist's chevron, or a browsable provider item) and `more`. Tapping a row plays it now.
 *  With `house`, the Sonos Playlists segment is a cover grid (decision 122); the card keeps rows. */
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
    .tabs { display: flex; gap: var(--s2); margin-top: var(--s2); overflow-x: auto; }
    .tabs button { min-height: 36px; padding: 0 var(--s3); border-radius: 999px; font-size: 15px; font-weight: 500; color: var(--fg-2);
      background: var(--track); white-space: nowrap; }
    .tabs button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
  `];

  @property({ attribute: false }) api: (Pick<ApiClient, "favorites" | "playlists"> & Partial<Pick<ApiClient, "providers" | "library" | "home" | "providerHome">>) | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** Bumped by the owner after a service is linked. */
  @property({ type: Number }) rev = 0;
  /** House mode: Sonos playlists as a cover grid. */
  @property({ type: Boolean, reflect: true }) house = false;
  @state() private seg: Seg = savedSeg();
  @state() private lists: Partial<Record<Seg, MediaItem[]>> = {};
  @state() private failed: Partial<Record<Seg, boolean>> = {};
  private asked = new Set<Seg>();
  /** Provider tabs: which tab is shown, the kind picked per provider, and loaded pages keyed `provider:kind`. */
  @state() private tab = ALL;
  /** Suggestion shelves per tab id; a failed load stays empty. */
  @state() private shelves: Record<string, Shelf[]> = {};
  private sasked = new Set<string>();
  @state() private provs: MusicProvider[] = [];
  @state() private kind: Record<string, string> = {};
  @state() private pages: Record<string, { items: MusicItem[]; next: string | null }> = {};
  @state() private pfailed: Record<string, boolean> = {};
  private pasked = new Set<string>();
  private provsAsked = false;

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("rev") && changed.get("rev") !== undefined) { this.asked.clear(); this.pasked.clear(); this.sasked.clear(); this.provsAsked = false; }
    void this.loadProviders();
    void this.loadShelves(this.tab);
    if (this.tab === ALL) void this.load(this.seg);
    else void this.loadPage(this.tab, this.kindOf(this.tab));
  }

  private async loadProviders() {
    if (this.provsAsked || !this.api?.providers) return;
    this.provsAsked = true;
    try {
      this.provs = (await this.api.providers()).filter((p) => p.status === "connected" && p.capabilities.includes("library")
        && p.library_kinds.length > 0 && p.id !== SONOS); // the built-in Sonos tab already covers it
    } catch { /* the Sonos tab still works */ }
    if (this.tab !== ALL && !this.provs.some((p) => p.id === this.tab)) this.tab = ALL;
  }

  private async loadShelves(tab: string) {
    const get = tab === ALL ? this.api?.home?.bind(this.api) : this.api?.providerHome && (() => this.api!.providerHome!(tab));
    if (!get || this.sasked.has(tab)) return;
    this.sasked.add(tab);
    try { this.shelves = { ...this.shelves, [tab]: (await get()) ?? [] }; } catch { /* suggestions are extra: the library still shows */ }
  }

  private suggestions() {
    return (this.shelves[this.tab] ?? []).map((sh) =>
      html`<re-shelf .shelf=${sh} .groupId=${this.group?.id ?? null} .actions=${this.actions}></re-shelf>`);
  }

  private kindOf(id: string) { return this.kind[id] ?? this.provs.find((p) => p.id === id)?.library_kinds[0] ?? ""; }

  private async loadPage(id: string, kind: string, more = false) {
    const key = `${id}:${kind}`;
    const cursor = more ? this.pages[key]?.next ?? undefined : undefined;
    if (!this.api?.library || !kind || (!more && this.pasked.has(key))) return;
    this.pasked.add(key);
    try {
      const page = await (cursor ? this.api.library(id, kind, cursor) : this.api.library(id, kind));
      const items = more ? [...(this.pages[key]?.items ?? []), ...page.items] : page.items;
      this.pages = { ...this.pages, [key]: { items, next: page.next } }; this.pfailed = { ...this.pfailed, [key]: false };
    } catch {
      this.pfailed = { ...this.pfailed, [key]: true };
    }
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

  private retryPage(key: string) { this.pasked.delete(key); this.pfailed = { ...this.pfailed, [key]: false }; }

  private fire(name: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true })); }

  private add(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.fire("toast", "Choose a room first");
    this.fire("toast", this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode,
      () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  private addRef(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.fire("toast", "Choose a room first");
    this.fire("toast", this.actions.playRef(this.group.id, (e as CustomEvent<MusicItem>).detail, mode,
      () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  private refRow(it: MusicItem) {
    return html`<re-media-row .item=${it} @play=${(e: Event) => this.addRef(e, "play_now")}
      @next=${(e: Event) => this.addRef(e, "next")} @end=${(e: Event) => this.addRef(e, "end")}></re-media-row>`;
  }

  private row(it: MediaItem) {
    const row = html`<re-media-row .item=${it} @play=${(e: Event) => this.add(e, "play_now")}
      @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`;
    return it.kind === "playlist"
      ? html`<div class="item">${row}<button class="chev" aria-label="Open ${it.title}" @click=${() => this.fire("open", it)}>${icon("chevronLeft")}</button></div>`
      : row;
  }

  private tabs() {
    if (!this.provs.length) return nothing;
    const all: Array<[string, string]> = [[ALL, "All"], ...this.provs.map((p): [string, string] => [p.id, p.name])];
    return html`<div class="tabs" role="group" aria-label="Source">
      ${all.map(([id, name]) => html`<button aria-pressed=${this.tab === id ? "true" : "false"} @click=${() => { this.tab = id; }}>${name}</button>`)}
    </div>`;
  }

  private provider(id: string) {
    const kinds = this.provs.find((p) => p.id === id)?.library_kinds ?? [];
    const kind = this.kindOf(id), key = `${id}:${kind}`, page = this.pages[key];
    return html`<div class="seg" role="group" aria-label="Library">
        ${kinds.map((k) => html`<button aria-pressed=${kind === k ? "true" : "false"} @click=${() => { this.kind = { ...this.kind, [id]: k }; }}>${cap(k)}</button>`)}
      </div>
      ${this.pfailed[key]
        ? html`<div class="fail"><p class="note muted">Couldn't load this list.</p><button class="retry" @click=${() => this.retryPage(key)}>Try again</button></div>`
        : page && !page.items.length ? html`<p class="note muted">Nothing here yet.</p>`
        : page ? html`${page.items.map((it) => this.refRow(it))}
            ${page.next ? html`<div class="fail"><button class="retry" @click=${() => this.loadPage(id, kind, true)}>Show more</button></div>` : nothing}`
        : nothing}`;
  }

  render() {
    const items = this.lists[this.seg];
    const head = html`<button class="services" @click=${() => this.fire("services")}><span>${icon("link")}Music services</span>
        <span class="go">${icon("chevronLeft")}</span></button>${this.tabs()}${this.suggestions()}`;
    if (this.tab !== ALL) return html`${head}${this.provider(this.tab)}`;
    return html`${head}
      <div class="seg" role="group" aria-label="Library">
        ${SEGS.map(([s, label]) => html`<button aria-pressed=${this.seg === s ? "true" : "false"} @click=${() => this.pick(s)}>${label}</button>`)}
      </div>
      ${this.failed[this.seg]
        ? html`<div class="fail"><p class="note muted">Couldn't load this list.</p><button class="retry" @click=${() => this.retry()}>Try again</button></div>`
        : items && !items.length ? html`<p class="note muted">${EMPTY[this.seg]}</p>`
        : items && this.house && this.seg === "playlists"
          ? html`<re-playlist-grid .items=${items} @play=${(e: Event) => this.add(e, "play_now")}></re-playlist-grid>`
        : items ? items.map((it) => this.row(it)) : nothing}`;
  }
}
