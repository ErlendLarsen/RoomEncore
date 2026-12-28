import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MediaItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { artSrc } from "../art";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./media-row";

/** An album opened from search: cover, three controls, tracks. Controls drive from the item it was opened with, since
 *  some services return an album header without a playable uri. Fires `back`, `toast`, and `more` (from a track row). */
@customElement("re-album")
export class AlbumView extends LitElement {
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
  `];

  @property({ attribute: false }) api: Pick<ApiClient, "album"> | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** The search result this view was opened from. */
  @property({ attribute: false }) item!: MediaItem;
  @state() private tracks: MediaItem[] = [];
  @state() private cover: string | null = null;
  @state() private status: "loading" | "ready" | "failed" = "loading";
  private loadId = 0;

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("item")) void this.load();
  }

  private async load() {
    const id = ++this.loadId;
    this.status = "loading";
    try {
      const r = await this.api!.album(this.item.service, this.item.id);
      if (id !== this.loadId) return;
      this.tracks = r.tracks; this.cover = r.album.art_url; this.status = "ready";
    } catch {
      if (id === this.loadId) this.status = "failed";
    }
  }

  private toast(text: string) { this.dispatchEvent(new CustomEvent("toast", { detail: text, bubbles: true, composed: true })); }

  private add(item: MediaItem, mode: EnqueueMode) {
    if (!this.group || !this.actions) return this.toast("Choose a speaker first");
    this.toast(this.actions.playItem(this.group.id, item, mode, () => this.toast("Couldn't add that. Try again.")));
  }

  private track(e: Event, mode: EnqueueMode) { e.stopPropagation(); this.add((e as CustomEvent<MediaItem>).detail, mode); }

  render() {
    const it = this.item;
    const art = it.art_url ?? this.cover;
    return html`<button class="back" aria-label="Back" @click=${() => this.dispatchEvent(new CustomEvent("back"))}>${icon("chevronLeft")}Back</button>
      <div class="art cover">${icon("album")}${art
        ? html`<img src=${artSrc(art)} alt="" @error=${(e: Event) => (e.target as HTMLElement).remove()} />` : nothing}</div>
      <div class="head"><h2>${it.title}</h2>${it.subtitle ? html`<p class="muted">${it.subtitle}</p>` : nothing}</div>
      <div class="actions">
        <button class="primary" @click=${() => this.add(it, "play_now")}>${icon("play")}Play</button>
        <button @click=${() => this.add(it, "next")}>${icon("playNext")}Play next</button>
        <button @click=${() => this.add(it, "end")}>${icon("queue")}Add to queue</button>
      </div>
      ${this.status === "failed"
        ? html`<div class="fail"><p class="note muted">Couldn't load this ${it.kind === "playlist" ? "playlist" : "album"}.</p><button class="retry" @click=${() => void this.load()}>Try again</button></div>`
        : this.status === "loading" ? html`<p class="note muted">Loading…</p>`
        : this.tracks.map((t) => html`<re-media-row .item=${t}
            @play=${(e: Event) => this.track(e, "play_now")} @next=${(e: Event) => this.track(e, "next")} @end=${(e: Event) => this.track(e, "end")}></re-media-row>`)}`;
  }
}
