import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, MediaItem } from "@roomencore/client";
import { icon } from "../icons";
import { parts, shared } from "../shared";

/** What to add: a service item, or a track already in the group's queue (the server reads its own DIDL). */
export type PlaylistSource = { uri: string; metadata?: string } | { group_id: string; queue_position: number };
type Api = Pick<ApiClient, "playlists" | "createPlaylist" | "addToPlaylist">;

/** Pick a Sonos playlist, or make one, and add one track to it. The toast is optimistic: it shows on tap, and a failure
 *  replaces it. Fires `toast` (detail: text) and `close`. */
@customElement("re-playlist-sheet")
export class PlaylistSheet extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { max-height: 70dvh; display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0;
      padding: var(--s2) var(--s4) calc(env(safe-area-inset-bottom) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); flex: none; }
    .head { display: flex; justify-content: space-between; align-items: center; flex: none; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .list { overflow-y: auto; overscroll-behavior: contain; margin-top: var(--s2); }
    .go { width: 100%; justify-content: flex-start; gap: var(--s3); padding: 0 var(--s2); border-radius: var(--r-tile);
      font-size: 17px; text-align: left; --icon: 22px; }
    .go span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .note { margin: var(--s2); font-size: 15px; }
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
  @state() private failed = false;
  @state() private creating = false;
  @state() private name = "";

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.creating = false; this.name = ""; void this.load(); }
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("creating") && this.creating) this.renderRoot.querySelector<HTMLElement>("input")?.focus();
    else if (changed.has("open") && this.open) this.renderRoot.querySelector<HTMLElement>(".go")?.focus();
  }

  private async load() {
    this.failed = false;
    try { this.lists = (await this.api!.playlists()) ?? []; } catch { this.failed = true; }
  }

  private fire(name: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true })); }

  /** Feedback first, then the call: the sheet is gone before the network answers. */
  private finish(title: string, send: (api: Api, src: PlaylistSource) => Promise<unknown>) {
    const src = this.source, api = this.api;
    if (!src || !api) return;
    this.fire("toast", `Added to ${title}`);
    this.fire("close");
    send(api, src).catch(() => this.fire("toast", `Couldn't add to ${title}`));
  }

  private create(e: Event) {
    e.preventDefault();
    const title = this.name.trim();
    if (title) this.finish(title, async (api, src) => api.addToPlaylist(await api.createPlaylist(title), src));
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${() => this.fire("close")}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Add to playlist"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.fire("close")}>
        <div class="grip"></div>
        <div class="head"><h2>Add to playlist</h2><button class="close" @click=${() => this.fire("close")}>Cancel</button></div>
        ${this.creating
          ? html`<form @submit=${(e: Event) => this.create(e)}>
              <input type="text" placeholder="Playlist name" aria-label="Playlist name" enterkeyhint="done" autocomplete="off"
                .value=${this.name} @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
              <button class="create" type="submit" ?disabled=${!this.name.trim()}>Create</button>
            </form>`
          : html`<div class="list">
              <button class="go" data-new @click=${() => { this.creating = true; }}>${icon("plus")}<span>New playlist</span></button>
              ${this.failed ? html`<p class="note muted">Couldn't load your playlists.</p>` : nothing}
              ${this.lists.map((p) => html`<button class="go" data-pl
                @click=${() => this.finish(p.title, (api, src) => api.addToPlaylist(p.id, src))}>${icon("queue")}<span>${p.title}</span></button>`)}
            </div>`}
      </div>
    </div>`;
  }
}
