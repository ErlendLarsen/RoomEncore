import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MediaItem, MusicItem, MusicProvider, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { shared } from "../shared";
import "./media-row";
import "./more-sentinel";
import "./playlist-grid";
import "./shelf";
import { kindChips, navStyles, sourceTabs, type NavItem } from "./library-nav";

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

/** The Library tab: an All tab then a tab per connected library provider (plus a Music services button), suggestion shelves, kind chips, and rows.
 *  Fires `toast`, `services`, `open` (a playlist's chevron, or a browsable provider item) and `more`. Tapping a row plays it now.
 *  With `house`, the Sonos Playlists segment is a cover grid (decision 122); the card keeps rows. */
@customElement("re-library")
export class LibraryView extends LitElement {
  static styles = [shared, navStyles, css`
    :host { display: block; }
    .chev svg { transform: rotate(180deg); }
    .item { display: flex; align-items: center; }
    .item re-media-row { flex: 1; min-width: 0; }
    .chev { color: var(--fg-2); --icon: 20px; }
    .note { margin: var(--s4) 0 var(--s2); font-size: 15px; text-align: center; }
    .retry { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .fail { text-align: center; }
    .newpl { width: 100%; justify-content: flex-start; gap: var(--s3); padding: 0 var(--s2); border-radius: var(--r-tile);
      font-size: 17px; --icon: 22px; }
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
  /** Lists whose next page is loading, and those whose next page didn't load (the list itself stays). */
  @state() private pbusy: Record<string, boolean> = {};
  @state() private pmoreFailed: Record<string, boolean> = {};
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
    if (more && (!cursor || this.pbusy[key])) return;
    this.pasked.add(key);
    if (more) { this.pbusy = { ...this.pbusy, [key]: true }; this.pmoreFailed = { ...this.pmoreFailed, [key]: false }; }
    try {
      const page = await (cursor ? this.api.library(id, kind, cursor) : this.api.library(id, kind));
      const items = more ? [...(this.pages[key]?.items ?? []), ...page.items] : page.items;
      this.pages = { ...this.pages, [key]: { items, next: page.next } }; this.pfailed = { ...this.pfailed, [key]: false };
    } catch {
      if (more) this.pmoreFailed = { ...this.pmoreFailed, [key]: true };
      else this.pfailed = { ...this.pfailed, [key]: true };
    }
    if (more) this.pbusy = { ...this.pbusy, [key]: false };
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
    if (!this.group || !this.actions) return this.fire("toast", "Choose a speaker first");
    this.fire("toast", this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode,
      () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  private addRef(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.fire("toast", "Choose a speaker first");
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

  private newPlaylist(provider: string) {
    return html`<button class="newpl"  @click=${() => this.fire("new-playlist", { provider })}>${icon("plus")}New playlist</button>`;
  }

  private tabs() {
    const items: NavItem[] = this.provs.length ? [{ id: ALL, label: "All" }, ...this.provs.map((p) => ({ id: p.id, label: p.name }))] : [];
    const services = html`<button class="services" aria-label="Music services" @click=${() => this.fire("services")}>${icon("link")}</button>`;
    return sourceTabs(items, this.tab, (id) => { this.tab = id; }, services);
  }

  private provider(id: string) {
    const kinds = this.provs.find((p) => p.id === id)?.library_kinds ?? [];
    const kind = this.kindOf(id), key = `${id}:${kind}`, page = this.pages[key];
    // An added service only has its folders: a lone "Browse" chip picks nothing.
    const picks = kinds.length === 1 && kinds[0] === "browse" ? [] : kinds;
    const chips = kindChips(picks.map((k): NavItem => ({ id: k, label: cap(k) })), kind, (k) => { this.kind = { ...this.kind, [id]: k }; });
    const prov = this.provs.find((p) => p.id === id);
    const create = kind !== "playlists" || !prov ? nothing
      : prov.capabilities.includes("playlist_edit") ? this.newPlaylist(id)
      : id === "spotify" ? html`<p class="note muted">Spotify linked through Sonos can't be edited here.</p>` : nothing;
    return html`${chips}${create}
      ${this.pfailed[key]
        ? html`<div class="fail"><p class="note muted">Couldn't load this list.</p><button class="retry" @click=${() => this.retryPage(key)}>Try again</button></div>`
        : page && !page.items.length ? html`<p class="note muted">Nothing here yet.</p>`
        : page ? html`${page.items.map((it) => this.refRow(it))}
            ${page.next ? html`<re-more .busy=${!!this.pbusy[key]} .failed=${!!this.pmoreFailed[key]}
              @more=${() => void this.loadPage(id, kind, true)}></re-more>` : nothing}`
        : html`<p class="note muted">Loading…</p>`}`;
  }

  render() {
    const items = this.lists[this.seg];
    return html`${this.tabs()}<div role="tabpanel" aria-label="Library">${this.tab === ALL ? this.all(items) : html`${this.suggestions()}${this.provider(this.tab)}`}</div>`;
  }

  private all(items: MediaItem[] | undefined) {
    const chips = kindChips(SEGS.map(([id, label]): NavItem => ({ id, label })), this.seg, (id) => this.pick(id as Seg));
    return html`${this.suggestions()}${chips}${this.seg === "playlists" ? this.newPlaylist(SONOS) : nothing}
      ${this.failed[this.seg]
        ? html`<div class="fail"><p class="note muted">Couldn't load this list.</p><button class="retry" @click=${() => this.retry()}>Try again</button></div>`
        : items && !items.length ? html`<p class="note muted">${EMPTY[this.seg]}</p>`
        : items && this.house && this.seg === "playlists"
          ? html`<re-playlist-grid .items=${items} @play=${(e: Event) => this.add(e, "play_now")}></re-playlist-grid>`
        : items ? items.map((it) => this.row(it)) : html`<p class="note muted">Loading…</p>`}`;
  }
}
