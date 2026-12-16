import { html, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { MusicItem } from "@roomencore/client";
import "../views/search-view";
import "../views/music-detail-view";
import { hasArtistPage } from "../views/artist-view";
import { SearchModel } from "../search-model";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";

const DEFAULT_HEIGHT = 420;
const STYLE = html`<style>
  .scroll { overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; padding: var(--s1) var(--s3) var(--s3);
    --folder-more: none; /* the card has no ⋯ sheet */ }
</style>`;

type Pushed = { item: MusicItem; artist: boolean };

/** `custom:roomencore-search`: search music and play it in one speaker, scrolling inside a fixed height. Opening a music item shows its detail in place. */
export class RoomEncoreSearchCard extends RoomEncoreCardBase {
  private search: SearchModel | null = null;
  private searchFor: CardSession | null = null;
  private rev = 0;
  /** Opened pages, the shown one last: a detail, or an artist page with a release over it. */
  private pages: Pushed[] = [];
  private height = DEFAULT_HEIGHT;

  setConfig(config: CardConfig & { height?: number }) {
    const h = Number(config?.height);
    this.height = Number.isFinite(h) && h > 0 ? h : DEFAULT_HEIGHT;
    super.setConfig(config);
  }

  getCardSize() { return 6; }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.search?.stop();
    this.search = null;
    this.searchFor = null;
  }

  private model(session: CardSession) {
    if (this.search && this.searchFor !== session) { this.search.stop(); this.search = null; }
    if (!this.search) {
      this.searchFor = session;
      this.search = new SearchModel(session.api, () => { this.rev++; this.paint(); });
    }
    return this.search;
  }

  private onOpen(e: CustomEvent<unknown>) {
    e.stopPropagation();
    const d = e.detail;
    if (d && typeof d === "object" && "ref" in d) void this.openItem(d as MusicItem);
    else this.toast("Open RoomEncore to do that");
  }

  private async openItem(item: MusicItem) {
    const pages = this.pages;
    const artist = item.kind === "artist" && await hasArtistPage(this.session?.api ?? null, item);
    if (this.pages !== pages) return;
    this.pages = [...pages, { item, artist }];
    this.paint();
  }

  private back() {
    this.pages = this.pages.slice(0, -1);
    this.paint();
  }

  private view(p: Pushed, session: CardSession) {
    return p.artist
      ? html`<re-artist .api=${session.api} .item=${p.item} .group=${this.group} .actions=${session.actions}
        @back=${() => this.back()} @open=${(e: CustomEvent<unknown>) => this.onOpen(e)}></re-artist>`
      : html`<re-music-detail .api=${session.api} .item=${p.item} .group=${this.group} .actions=${session.actions}
        @back=${() => this.back()} @open=${(e: CustomEvent<unknown>) => this.onOpen(e)}></re-music-detail>`;
  }

  protected renderBody(): TemplateResult {
    const session = this.session;
    const actions = session?.actions ?? null;
    if (this.pages.length && session) {
      // Each page has its own box, so it starts at the top and an artist page stays as it was under a release.
      const top = this.pages[this.pages.length - 1];
      return html`${STYLE}${repeat(this.pages, (p) => p, (p) =>
        html`<div class="scroll" ?hidden=${p !== top} style="height:${this.height}px">${this.view(p, session)}</div>`)}`;
    }
    const model = session ? this.model(session) : null;
    return html`${STYLE}<div class="scroll" style="height:${this.height}px"><re-search .model=${model} .rev=${this.rev} .group=${this.group} .actions=${actions}
      @open=${(e: CustomEvent<unknown>) => this.onOpen(e)}></re-search></div>`;
  }
}

registerCard("roomencore-search", RoomEncoreSearchCard, "RoomEncore search", "Search music and play it in one speaker.");
