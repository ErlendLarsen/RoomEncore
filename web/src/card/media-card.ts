import { html, nothing, type TemplateResult } from "lit";
import type { MediaListItem, MediaListSection } from "@roomencore/client";
import { artSrc } from "../art";
import { icon } from "../icons";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";

const KNOWN = ["favorites", "playlists", "recent", "suggestions"];
const clamp = (n: unknown, lo: number, hi: number, dflt: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt;
};

const STYLE = html`<style>
  .wrap { padding: var(--s3, 12px) var(--s4); }
  h3 { margin: var(--s3, 12px) 0 var(--s2); font-size: 15px; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: var(--s3, 12px); }
  .tile { display: block; min-width: 0; padding: 0; text-align: left; font: inherit; color: var(--fg); background: none; border: 0; cursor: pointer; }
  .cover { position: relative; display: grid; place-items: center; aspect-ratio: 1; border-radius: var(--r-tile, 12px); background: var(--track); overflow: hidden; color: var(--fg-2); }
  .cover svg { width: 40%; height: 40%; }
  .cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .tile b, .tile span { display: block; overflow: hidden; font-size: 13px; }
  .tile b { margin-top: 6px; font-weight: 500; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; }
  .tile span { color: var(--fg-2); text-overflow: ellipsis; white-space: nowrap; }
  .note { padding: var(--s2) 0; }
</style>`;

/** `custom:roomencore-media`: a cover grid of favourites, playlists, recently played or usual picks; tap plays it in the speaker. */
export class RoomEncoreMediaCard extends RoomEncoreCardBase {
  private data: MediaListSection[] | null = null;
  private failed = false;
  private loadedKey: string | null = null;
  private dropped = false;

  setConfig(config: CardConfig) {
    this.loadedKey = null;
    super.setConfig(config);
  }

  getCardSize() { return 6; }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.loadedKey = null;
  }

  private get sections() {
    const asked = Array.isArray(this.config.sections) ? (this.config.sections as unknown[]) : [];
    const known = [...new Set(asked.filter((s): s is string => typeof s === "string" && KNOWN.includes(s)))];
    return known.length ? known : ["favorites"];
  }

  private get limit() { return clamp(this.config.limit, 1, 50, 12); }

  /** Loads once per session, section list, limit and speaker, and again after the server link comes back; no polling. */
  private load(session: CardSession) {
    if (session.store.status === "closed") this.dropped = true;
    else if (this.dropped && session.store.status === "open") {
      this.dropped = false;
      this.loadedKey = null;
    }
    const speaker = this.speakerId ?? undefined;
    const key = `${this.sections}|${this.limit}|${speaker ?? ""}`;
    if (this.loadedKey === key) return;
    this.loadedKey = key;
    this.data = null;
    this.failed = false;
    session.api.media(this.sections, this.limit, speaker).then(
      (d) => { if (this.loadedKey === key) { this.data = d; this.paint(); } },
      () => { if (this.loadedKey === key) { this.failed = true; this.paint(); } });
  }

  private play(item: MediaListItem) {
    const session = this.session;
    const g = this.group;
    if (!session || !g) return;
    const fail = () => this.toast("Couldn't play that");
    if (item.ref) session.api.playRef(g.id, item.ref, "play_now").catch(fail);
    else if (item.uri) session.api.enqueue(g.id, item.uri, "play_now", item.metadata ?? undefined).catch(fail);
  }

  private tile(item: MediaListItem) {
    return html`<button class="tile" @click=${() => this.play(item)}>
      <div class="cover">${icon(item.kind === "album" ? "album" : item.kind === "playlist" ? "queue" : "music")}${item.art_url
        ? html`<img src=${artSrc(item.art_url)} alt="" loading="lazy" @error=${(e: Event) => (e.target as HTMLElement).remove()} />` : nothing}</div>
      <b>${item.title}</b>${item.subtitle ? html`<span>${item.subtitle}</span>` : nothing}
    </button>`;
  }

  private section(s: MediaListSection, title: string | undefined) {
    const body = s.error ? html`<div class="note">Couldn't load</div>`
      : !s.items.length ? html`<div class="note">Nothing here yet</div>`
      : html`<div class="grid">${s.items.map((i) => this.tile(i))}</div>`;
    return html`<h3>${title ?? s.title}</h3>${body}`;
  }

  protected renderBody(): TemplateResult {
    const session = this.session;
    if (!session) return html``;
    this.load(session);
    const cols = clamp(this.config.columns, 2, 8, 4);
    let body: TemplateResult;
    if (this.failed) body = html`<div class="note">Couldn't load <button class="retry" @click=${() => { this.loadedKey = null; this.paint(); }}>Try again</button></div>`;
    else if (!this.data) body = html`<div class="note">Loading…</div>`;
    else {
      const custom = typeof this.config.title === "string" && this.config.title ? this.config.title : undefined;
      body = html`${this.data.map((s) => this.section(s, this.data!.length === 1 ? custom : undefined))}`;
    }
    return html`${STYLE}<div class="wrap" style="--cols:${cols}">${body}</div>`;
  }
}

registerCard("roomencore-media", RoomEncoreMediaCard, "RoomEncore media", "A cover grid of favourites, playlists and recent music; tap to play on a speaker.");
