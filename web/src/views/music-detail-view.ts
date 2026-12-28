import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MusicItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { artSrc } from "../art";
import { icon } from "../icons";
import { PlaylistEdit } from "../playlist-edit";
import { deleteMessage } from "./playlist-manage-sheet";
import { parts, shared } from "../shared";
import "./media-row";
import "./more-sentinel";

type Api = Pick<ApiClient, "item" | "children" | "removeFromPlaylist" | "reorderPlaylist" | "renamePlaylist" | "deletePlaylist">;

/** A stop for a service that never runs out of pages (50 rows each). */
const MAX_PAGES = 20;

const CHANGED = "Playlist changed elsewhere — reloaded";

/** A provider item opened by ref (album, playlist, artist): header, play controls, children. An editable playlist gets an
 *  Edit mode to reorder and remove. Fires `back`, `toast`, and `open` (a browsable child bubbles up). */
@customElement("re-music-detail")
export class MusicDetailView extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; }
    .back { justify-content: flex-start; gap: var(--s1); padding: 0 var(--s2) 0 0; font-size: 17px; color: var(--fg); --icon: 24px; }
    .cover { width: min(240px, 32dvh); aspect-ratio: 1; margin: var(--s2) auto var(--s4); border-radius: var(--r-art);
      box-shadow: var(--shadow-art); --icon: 64px; }
    .head { text-align: center; }
    h2 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
    .head p { margin: var(--s1) 0 0; font-size: 15px; }
    .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s2); margin: var(--s4) 0; }
    .actions button, .retry { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); --icon: 18px; }
    .actions button { padding: 0 var(--s3); }
    .actions button.primary { background: var(--fg); color: var(--bg); }
    .fail { text-align: center; }
    .note { margin: var(--s4) 0 var(--s2); font-size: 15px; text-align: center; }
    .erow { display: flex; align-items: center; gap: var(--s1); }
    .erow re-media-row { flex: 1; min-width: 0; }
    .name { width: 100%; box-sizing: border-box; height: 44px; margin-bottom: var(--s3); padding: 0 var(--s4); border: 0;
      border-radius: 12px; background: var(--track); color: var(--fg); font: inherit; font-size: 16px; text-align: center; }
    .ask { text-align: center; margin: var(--s2) 0; font-size: 15px; }
    .actions .danger { color: var(--fg-2); }
    .erow button { min-width: 36px; min-height: 36px; --icon: 18px; color: var(--fg-2); }
  `];

  @property({ attribute: false }) api: Api | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playRef"> | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** The item this view was opened with; refreshed from `api.item`. */
  @property({ attribute: false }) item!: MusicItem;
  /** The text of the Home button; null shows none. Fires `pin`. */
  @property({ attribute: false }) pinLabel: string | null = null;
  @state() private head: MusicItem | null = null;
  @state() private rows: MusicItem[] = [];
  @state() private status: "loading" | "ready" | "failed" = "loading";
  /** The cursor for the rows after the ones shown, and whether fetching them is under way or failed. */
  @state() private next: string | null = null;
  @state() private moreBusy = false;
  @state() private moreFailed = false;
  @state() private edit: PlaylistEdit | null = null;
  @state() private saving = false;
  /** The name field in Edit mode, and whether the delete question is showing. */
  @state() private name = "";
  @state() private asking = false;
  private loadId = 0;

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("item")) { this.edit = null; this.asking = false; void this.load(); }
  }

  private async load() {
    const id = ++this.loadId, ref = this.item.ref;
    if (!this.api) return;
    this.status = "loading";
    try {
      // A shelf (a genre tile) is only a container: the provider has no item for it, so it is its own header.
      const [head, page] = await Promise.all([
        this.item.kind === "shelf" ? this.item : this.api.item(ref), this.api.children(ref, undefined)]);
      const rows = [...page.items];
      // An album is short enough to show whole; anything else loads its next page as you scroll toward the end.
      let next = page.next;
      for (let n = 1; this.item.kind === "album" && next && n < MAX_PAGES && id === this.loadId; n++) {
        const more = await this.api.children(ref, next);
        rows.push(...more.items);
        next = more.next;
      }
      if (id !== this.loadId) return;
      this.next = next; this.moreBusy = false; this.moreFailed = false;
      // An added service can't name a container it hasn't listed since it started: keep what we opened.
      this.head = { ...head, title: head.title || this.item.title, subtitle: head.subtitle || this.item.subtitle,
        art_url: head.art_url || this.item.art_url };
      this.rows = rows; this.status = "ready";
    } catch {
      if (id === this.loadId) this.status = "failed";
    }
  }

  /** The next page of children, appended below the rows shown. */
  private async more() {
    const api = this.api, cursor = this.next, id = this.loadId, ref = this.item.ref;
    if (!api || !cursor || this.moreBusy) return;
    this.moreBusy = true; this.moreFailed = false;
    try {
      const page = await api.children(ref, cursor);
      if (id !== this.loadId) return;
      this.rows = [...this.rows, ...page.items];
      this.next = page.next;
    } catch {
      if (id === this.loadId) this.moreFailed = true;
    } finally { if (id === this.loadId) this.moreBusy = false; }
  }

  /** Every remaining page: editing and saving a playlist work on all of it. */
  private async loadRest() {
    for (let n = 0; this.next && !this.moreFailed && n < MAX_PAGES; n++) await this.more();
  }

  private fire(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private play(it: MusicItem, mode: EnqueueMode) {
    if (!this.group || !this.actions) return this.fire("toast", "Choose a speaker first");
    this.fire("toast", this.actions.playRef(this.group.id, it, mode, () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  private onRow(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    this.play((e as CustomEvent<MusicItem>).detail, mode);
  }

  private change(fn: (e: PlaylistEdit) => void) {
    if (!this.edit) return;
    fn(this.edit);
    this.requestUpdate();
  }

  /** Remove first (it changes the snapshot), re-read the fresh entry ids, then reorder with them. */
  private async save() {
    const edit = this.edit, api = this.api, ref = this.item.ref;
    if (!edit || !api || this.saving) return;
    const { removed } = edit.result();
    const kept = edit.entries;
    const orig = this.rows.filter((r) => !removed.includes(r.entry_id ?? ""));
    const title = (this.head ?? this.item).title, newName = this.name.trim();
    if (!newName) return;
    this.saving = true;
    try {
      if (newName !== title) {
        try { await api.renamePlaylist(ref, newName); } catch { this.fire("toast", "Couldn't rename"); this.saving = false; return; }
        this.fire("playlist-changed", { ref, deleted: false });
      }
      let fresh = orig;
      if (removed.length) {
        await api.removeFromPlaylist(ref, removed);
        fresh = [];
        for (let page = await api.children(ref, undefined), n = 1; ; n++) {
          fresh.push(...page.items);
          if (!page.next || n >= MAX_PAGES) break;
          page = await api.children(ref, page.next);
        }
        if (fresh.length !== orig.length) throw new Changed();
      }
      const idOf = new Map(orig.map((r, i) => [r.entry_id, fresh[i]!.entry_id ?? ""]));
      const order = kept.map((k) => idOf.get(k.entry_id) ?? "");
      if (order.some((id, i) => id !== (fresh[i]!.entry_id ?? ""))) await api.reorderPlaylist(ref, order);
      this.edit = null;
    } catch (err) {
      const e = err as { status?: number; code?: string };
      if (err instanceof Changed || e.status === 409 || e.code === "playlist_changed") {
        this.edit = null; this.fire("toast", CHANGED);
      } else {
        this.fire("toast", "Couldn't save the playlist. Try again.");
        this.saving = false;
        return;
      }
    }
    this.saving = false;
    await this.load();
  }

  private async destroy() {
    const api = this.api, ref = this.item.ref;
    if (!api || this.saving) return;
    this.saving = true;
    try {
      await api.deletePlaylist(ref);
    } catch {
      this.fire("toast", "Couldn't delete");
      this.saving = false;
      return;
    }
    this.saving = false;
    this.edit = null; this.asking = false;
    this.fire("playlist-changed", { ref, deleted: true });
    this.fire("back");
  }

  private async startEdit(it: MusicItem) {
    await this.loadRest();
    if (this.next) { this.fire("toast", "Couldn't load the whole playlist. Try again."); return; }
    this.name = it.title; this.asking = false; this.edit = new PlaylistEdit(this.rows);
  }

  private editHead(it: MusicItem) {
    return html`<input class="name" type="text" aria-label="Playlist name" autocomplete="off" .value=${this.name}
        @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
      ${it.provider === "spotify" ? html`<p class="note muted">Removing a song removes every copy of it.</p>` : nothing}`;
  }

  private deletePrompt(it: MusicItem) { return it.provider === "spotify" ? deleteMessage(it.title, it.provider) : "Delete this playlist? This can't be undone."; }

  private row(it: MusicItem, i: number) {
    if (!this.edit) {
      return html`<re-media-row .item=${it} @play=${(e: Event) => this.onRow(e, "play_now")}
        @next=${(e: Event) => this.onRow(e, "next")} @end=${(e: Event) => this.onRow(e, "end")}></re-media-row>`;
    }
    const n = this.edit.entries.length;
    return html`<div class="erow"><re-media-row .item=${it}></re-media-row>
      <button class="up" aria-label="Move up" ?disabled=${i === 0} @click=${() => this.change((e) => e.move(i, i - 1))}>▲</button>
      <button class="down" aria-label="Move down" ?disabled=${i === n - 1} @click=${() => this.change((e) => e.move(i, i + 1))}>▼</button>
      <button class="remove" aria-label="Remove" @click=${() => this.change((e) => e.remove(i))}>${icon("close")}</button></div>`;
  }

  render() {
    const it = this.head ?? this.item;
    const list = this.edit ? this.edit.entries : this.rows;
    return html`<button class="back" aria-label="Back" @click=${() => this.fire("back")}>${icon("chevronLeft")}Back</button>
      <div class="art cover">${icon("album")}${it.art_url
        ? html`<img src=${artSrc(it.art_url)} alt="" @error=${(e: Event) => (e.target as HTMLElement).remove()} />` : nothing}</div>
      <div class="head">${this.edit ? this.editHead(it) : html`<h2>${it.title}</h2>`}${it.subtitle ? html`<p class="muted">${it.subtitle}</p>` : nothing}</div>
      <div class="actions">
        ${this.edit ? html`<button class="primary done" ?disabled=${this.saving || !this.name.trim()} @click=${() => this.save()}>Done</button>
            <button class="cancel" @click=${() => { this.edit = null; this.asking = false; }}>Cancel</button>
            <button class="delete danger" ?disabled=${this.saving} @click=${() => { this.asking = true; }}>Delete playlist</button>`
          : html`${it.playable ? html`<button class="primary" @click=${() => this.play(it, "play_now")}>${icon("play")}Play</button>` : nothing}
            ${it.playable && it.kind !== "station" ? html`<button @click=${() => this.play(it, "next")}>${icon("playNext")}Play next</button>
              <button @click=${() => this.play(it, "end")}>${icon("queue")}Add to queue</button>` : nothing}
            ${this.head?.editable && this.status === "ready" ? html`<button class="edit" @click=${() => this.startEdit(it)}>Edit</button>` : nothing}
            ${this.pinLabel ? html`<button class="pin" @click=${() => this.fire("pin")}>${this.pinLabel}</button>` : nothing}`}
      </div>
      ${this.edit && this.asking ? html`<p class="ask">${this.deletePrompt(it)}</p>
        <div class="actions"><button class="keep" @click=${() => { this.asking = false; }}>Keep</button>
          <button class="primary confirm" ?disabled=${this.saving} @click=${() => void this.destroy()}>Delete</button></div>` : nothing}
      ${!this.edit && this.status === "ready" && it.kind === "playlist" && !it.editable
        ? html`<p class="note muted" style="text-align:center">You can't edit this playlist.</p>` : nothing}
      ${this.status === "failed" ? html`<div class="fail"><p class="note muted">Couldn't load this.</p>
          <button class="retry" @click=${() => this.load()}>Try again</button></div>`
        : this.status === "loading" && !list.length ? html`<p class="note muted">Loading…</p>`
        : this.status === "ready" && !list.length ? html`<p class="note muted">Nothing here yet.</p>`
        : html`${list.map((r, i) => this.row(r, i))}
          ${!this.edit && this.status === "ready" && this.next
            ? html`<re-more .busy=${this.moreBusy} .failed=${this.moreFailed} @more=${() => void this.more()}></re-more>` : nothing}`}`;
  }
}

class Changed extends Error {}
