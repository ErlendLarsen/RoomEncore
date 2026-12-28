import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, MediaItem, MusicItem } from "@roomencore/client";
import { icon } from "../icons";
import { parts, shared, retryFocus } from "../shared";
import { recentPlaylists, rememberPlaylist } from "../recent-playlists";

/** What to add: a music ref (any provider's playlists), a service item, or a track already in the group's queue. */
export type PlaylistSource = { ref: string; provider: string } | { uri: string; metadata?: string }
  | { group_id: string; queue_position: number };
type LegacySource = Exclude<PlaylistSource, { ref: string }>;
type Api = Partial<Pick<ApiClient, "playlists" | "createPlaylist" | "addToPlaylist" | "library" | "children"
  | "createMusicPlaylist" | "addToMusicPlaylist" | "removeFromPlaylist" | "providers">>;
type Row = { key: string; title: string; add: () => void };

/** Pick a playlist, or make one, and add one track to it. Fires `toast` (detail: text) and `close`.
 *  Legacy sources: Sonos playlists, optimistic toast. Ref sources: the item's provider's editable playlists plus Sonos
 *  ones, recent first; the add waits for the server, which reports duplicates, and the sheet asks before keeping one. */
@customElement("re-playlist-sheet")
export class PlaylistSheet extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { max-height: calc(var(--card-h, 100dvh) * .7); display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0;
      padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); flex: none; }
    .head { display: flex; justify-content: space-between; align-items: center; flex: none; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }    .list { overflow-y: auto; overscroll-behavior: contain; margin-top: var(--s2); }
    .go { width: 100%; justify-content: flex-start; gap: var(--s3); padding: 0 var(--s2); border-radius: var(--r-tile);
      font-size: 17px; text-align: left; --icon: 22px; }
    .go span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .note { margin: var(--s2); font-size: 15px; }
    .sec { margin: var(--s3) var(--s2) var(--s1); font-size: 13px; font-weight: 500; }
    .ask { margin: var(--s4) var(--s2); font-size: 17px; }
    .row { display: flex; gap: var(--s2); justify-content: flex-end; }
    .row button { padding: 0 var(--s4); border-radius: 999px; font-weight: 500; background: var(--track); }
    .row [data-yes] { background: var(--fg); color: var(--bg); }
    form { display: flex; gap: var(--s2); margin-top: var(--s3); }
    input { flex: 1; min-width: 0; box-sizing: border-box; height: 44px; padding: 0 var(--s4); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none; }
    input::placeholder { color: var(--fg-2); }
    .create { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--fg); color: var(--bg); }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) api: Api | null = null;
  @property({ attribute: false }) source: PlaylistSource | null = null;
  @state() private lists: MediaItem[] = [];
  @state() private music: MusicItem[] = [];
  /** A duplicate add waiting on "Add anyway?": the playlist it went into. */
  @state() private dup: MusicItem | null = null;
  @state() private failed = false;
  @state() private loading = false;
  @state() private creating = false;
  @state() private name = "";
  /** Where "New playlist" goes for a ref source: its provider, or Sonos when that provider can't edit (Spotify via Sonos). */
  private newIn = "sonos";

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.creating = false; this.name = ""; this.dup = null; void this.load(); }
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("creating") && this.creating) this.renderRoot.querySelector<HTMLElement>("input")?.focus();
    else if (changed.has("open") && this.open) this.renderRoot.querySelector<HTMLElement>(".go")?.focus();
  }

  private get ref() { const s = this.source; return s && "ref" in s ? s : null; }

  private async load() {
    this.failed = false; this.loading = true;
    const r = this.ref;
    try {
      if (!r) { this.lists = (await this.api!.playlists!()) ?? []; return; }
      this.music = [];
      this.newIn = r.provider === "sonos" ? "sonos" : r.provider;
      const known = await this.api!.providers?.().catch(() => undefined);
      const p = known?.find((x) => x.id === r.provider);
      const own = !p || p.capabilities.includes("playlist_edit");
      if (!own) this.newIn = "sonos";
      const providers = !own || r.provider === "sonos" || r.ref.startsWith("sonos:raw:") ? ["sonos"] : [r.provider, "sonos"];
      const all = (await Promise.all(providers.map((p) => this.allPlaylists(p)))).flat();
      this.music = all.filter((p) => p.editable).sort((a, b) => a.title.localeCompare(b.title));
    } catch { this.failed = true; } finally { this.loading = false; }
  }

  private async allPlaylists(provider: string) {
    const out: MusicItem[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.api!.library!(provider, "playlists", cursor);
      out.push(...page.items);
      cursor = page.next ?? undefined;
    } while (cursor);
    return out;
  }

  private fire(name: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true })); }

  /** Feedback first, then the call: the sheet is gone before the network answers. */
  private finish(title: string, send: (api: Api, src: LegacySource) => Promise<unknown>) {
    const src = this.source as LegacySource | null, api = this.api;
    if (!src || !api) return;
    this.fire("toast", `Added to ${title}`);
    this.fire("close");
    send(api, src).catch(() => this.fire("toast", `Couldn't add to ${title}`));
  }

  /** Ref adds wait for the server: it says whether the track was already there. */
  private async addRef(pl: MusicItem | (() => Promise<MusicItem>)) {
    const r = this.ref, api = this.api;
    if (!r || !api) return;
    let title = typeof pl === "function" ? this.name.trim() : pl.title;
    try {
      const target = typeof pl === "function" ? await pl() : pl;
      title = target.title;
      const { duplicates } = await api.addToMusicPlaylist!(target.ref, [r.ref]);
      rememberPlaylist(target.ref);
      // Apple gives every copy of a song the same id, so an undo could remove the wrong one.
      const twice = duplicates.length && target.provider === "apple";
      if (duplicates.length && !twice) { this.dup = target; return; }
      this.fire("toast", twice ? `Added to ${title} — it's in there twice now` : `Added to ${title}`);
      this.fire("close");
    } catch {
      this.fire("close");
      this.fire("toast", `Couldn't add to ${title}`);
    }
  }

  /** "No" to a duplicate: the add appended, so the last entry is the one just added. */
  private async undoDup() {
    const pl = this.dup!, api = this.api!;
    this.dup = null;
    this.fire("close");
    try {
      let last: string | undefined, cursor: string | undefined;
      do {
        const page = await api.children!(pl.ref, cursor);
        last = page.items.at(-1)?.entry_id ?? last;
        cursor = page.next ?? undefined;
      } while (cursor);
      if (last) await api.removeFromPlaylist!(pl.ref, [last]);
    } catch { this.fire("toast", `Couldn't undo — it's in ${pl.title} twice`); }
  }

  private keepDup() {
    const title = this.dup!.title;
    this.dup = null;
    this.fire("toast", `Added to ${title}`);
    this.fire("close");
  }

  private create(e: Event) {
    e.preventDefault();
    const title = this.name.trim();
    if (!title) return;
    const r = this.ref;
    if (r) void this.addRef(() => this.api!.createMusicPlaylist!(this.newIn, title));
    else this.finish(title, async (api, src) => api.addToPlaylist!(await api.createPlaylist!(title), src));
  }

  private rows(): Row[] {
    if (!this.ref) {
      return this.lists.map((p) => ({ key: p.id, title: p.title,
        add: () => this.finish(p.title, (api, src) => api.addToPlaylist!(p.id, src)) }));
    }
    return this.music.map((p) => ({ key: p.ref, title: p.title, add: () => void this.addRef(p) }));
  }

  private renderRow(r: Row) {
    return html`<button class="go" data-pl @click=${r.add}>${icon("queue")}<span>${r.title}</span></button>`;
  }

  private renderList() {
    const rows = this.rows();
    const recent = this.ref ? recentPlaylists().map((k) => rows.find((r) => r.key === k)).filter((r): r is Row => !!r) : [];
    const rest = rows.filter((r) => !recent.includes(r));
    return html`<div class="list scroll">
      <button class="go" data-new @click=${() => { this.creating = true; }}>${icon("plus")}<span>New playlist</span></button>
      ${this.loading ? html`<p class="note muted">Loading…</p>` : nothing}
      ${this.failed ? html`<p class="note muted" role="alert">Couldn't load your playlists.</p>
        <button class="go" data-retry @click=${(e: Event) => { retryFocus(e); void this.load(); }}>${icon("repeat")}<span>Try again</span></button>` : nothing}
      ${recent.length ? html`<p class="sec muted">Recent</p>${recent.map((r) => this.renderRow(r))}
        <p class="sec muted">All playlists</p>` : nothing}
      ${rest.map((r) => this.renderRow(r))}
    </div>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${() => this.fire("close")}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Add to playlist"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.fire("close")}>
        <div class="grip"></div>
        <div class="head"><h2>Add to playlist</h2><button class="cancel" @click=${() => this.fire("close")}>Cancel</button></div>
        ${this.dup
          ? html`<p class="ask">Already in playlist. Add anyway?</p>
              <div class="row"><button data-no @click=${() => void this.undoDup()}>No</button>
                <button data-yes @click=${() => this.keepDup()}>Add anyway</button></div>`
          : this.creating
          ? html`<form @submit=${(e: Event) => this.create(e)}>
              <input type="text" placeholder="Playlist name" aria-label="Playlist name" enterkeyhint="done" autocomplete="off"
                .value=${this.name} @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
              <button class="create" type="submit" ?disabled=${!this.name.trim()}>Create</button>
            </form>`
          : this.renderList()}
      </div>
    </div>`;
  }
}
