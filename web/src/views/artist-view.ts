import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, ArtistPage, EnqueueMode, Group, MusicItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { artSrc } from "../art";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./media-row";

/** True for an artist whose service has an artist page (`links`); others open as a plain detail page. */
export async function hasArtistPage(api: Pick<ApiClient, "providers"> | null, item: MusicItem): Promise<boolean> {
  // An Apple library artist (`r.`) has no catalog id, so no artist page.
  if (item.kind !== "artist" || !api || item.ref.startsWith("apple:artist:r.")) return false;
  try {
    return (await api.providers()).some((p) => p.id === item.provider && p.capabilities.includes("links"));
  } catch { return false; }
}

/** The codes that mean the service's link is gone: the cure is to link it again. */
export const needsRelink = (e: unknown) =>
  ["provider_auth_expired", "provider_not_connected"].includes((e as { code?: string }).code ?? "");

/** An artist: picture and name, top songs, then releases by section. Fires `back`, `toast`, `open` (a release),
 *  `link-service` (the link needs renewing) and, from its rows, `more`. */
@customElement("re-artist")
export class ArtistView extends LitElement {
  static styles = [shared, parts, css`
    :host { display: block; }
    .back { justify-content: flex-start; gap: var(--s1); padding: 0 var(--s2) 0 0; font-size: 17px; color: var(--fg); --icon: 24px; }
    .cover { width: 240px; height: 240px; margin: var(--s2) auto var(--s4); border-radius: 50%;
      box-shadow: var(--shadow-art); --icon: 64px; }
    h2 { margin: 0; text-align: center; font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
    h3 { margin: var(--s4) 0 var(--s1); font-size: 17px; font-weight: 600; }
    .retry { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .fail { text-align: center; }
    .note { margin: var(--s4) 0 var(--s2); font-size: 15px; text-align: center; }
  `];

  @property({ attribute: false }) api: Pick<ApiClient, "artist"> | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playRef"> | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** The artist this view was opened with. */
  @property({ attribute: false }) item!: MusicItem;
  @state() private page: ArtistPage | null = null;
  @state() private failed = false;
  private loadId = 0;

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("item")) void this.load();
  }

  private async load() {
    const id = ++this.loadId;
    if (!this.api) return;
    this.page = null; this.failed = false;
    try {
      const page = await this.api.artist(this.item.ref);
      if (id === this.loadId) this.page = page;
    } catch (e) {
      if (id !== this.loadId) return;
      this.failed = true;
      if (this.isConnected && needsRelink(e)) this.fire("link-service");
    }
  }

  private fire(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private onRow(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.fire("toast", "Choose a speaker first");
    this.fire("toast", this.actions.playRef(this.group.id, (e as CustomEvent<MusicItem>).detail, mode,
      () => this.fire("toast", "Couldn't add that. Try again.")));
  }

  /** A release row is browsable, so a tap fires `open` (which bubbles on) instead of `play`. */
  private section(title: string, items: MusicItem[]) {
    if (!items.length) return nothing;
    return html`<h3>${title}</h3>${items.map((it) => html`<re-media-row .item=${it} @play=${(e: Event) => this.onRow(e, "play_now")}
      @next=${(e: Event) => this.onRow(e, "next")} @end=${(e: Event) => this.onRow(e, "end")}></re-media-row>`)}`;
  }

  private body() {
    if (this.failed) {
      return html`<div class="fail"><p class="note muted">Couldn't load this.</p>
        <button class="retry" @click=${() => this.load()}>Try again</button></div>`;
    }
    const page = this.page;
    if (!page) return nothing;
    if (!page.top.length && !page.sections.some((s) => s.items.length)) return html`<p class="note muted">Nothing here yet.</p>`;
    return html`${this.section("Top songs", page.top)}${page.sections.map((s) => this.section(s.title, s.items))}`;
  }

  render() {
    const art = this.page?.artist.art_url ?? this.item.art_url;
    return html`<button class="back" aria-label="Back" @click=${() => this.fire("back")}>${icon("chevronLeft")}Back</button>
      <div class="art cover">${icon("album")}${art
        ? html`<img src=${artSrc(art)} alt="" @error=${(e: Event) => (e.target as HTMLElement).remove()} />` : nothing}</div>
      <h2>${this.item.title || this.page?.artist.title}</h2>
      ${this.body()}`;
  }
}
