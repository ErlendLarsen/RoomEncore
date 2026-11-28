import { html, type TemplateResult } from "lit";
import type { MusicItem } from "@roomencore/client";
import "../views/search-view";
import "../views/music-detail-view";
import { SearchModel } from "../search-model";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";

const DEFAULT_HEIGHT = 420;
const STYLE = html`<style>
  .scroll { overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; padding: var(--s1) var(--s3) var(--s3); }
</style>`;

/** `custom:roomencore-search`: search music and play it in one speaker, scrolling inside a fixed height. Opening a music item shows its detail in place. */
export class RoomEncoreSearchCard extends RoomEncoreCardBase {
  private search: SearchModel | null = null;
  private searchFor: CardSession | null = null;
  private rev = 0;
  private pushed: MusicItem | null = null;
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
    if (d && typeof d === "object" && "ref" in d) { this.pushed = d as MusicItem; this.paint(); }
    else this.toast("Open RoomEncore to do that");
  }

  protected renderBody(): TemplateResult {
    const session = this.session;
    const actions = session?.actions ?? null;
    if (this.pushed && session) {
      // Its own template (not shared with the results below), so the detail starts scrolled to the top.
      return html`${STYLE}<div class="scroll" style="height:${this.height}px"><re-music-detail .api=${session.api} .item=${this.pushed} .group=${this.group} .actions=${actions}
        @back=${() => { this.pushed = null; this.paint(); }}></re-music-detail></div>`;
    }
    const model = session ? this.model(session) : null;
    return html`${STYLE}<div class="scroll" style="height:${this.height}px"><re-search .model=${model} .rev=${this.rev} .group=${this.group} .actions=${actions}
      @open=${(e: CustomEvent<unknown>) => this.onOpen(e)}></re-search></div>`;
  }
}

registerCard("roomencore-search", RoomEncoreSearchCard, "RoomEncore search", "Search music and play it in one speaker.");
