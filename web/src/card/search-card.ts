import { html, type TemplateResult } from "lit";
import type { MusicItem } from "@roomencore/client";
import "../views/search-view";
import "../views/music-detail-view";
import { SearchModel } from "../search-model";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase } from "./base-card";

/** `custom:roomencore-search`: search music and play it in one speaker. Opening a music item shows its detail in place. */
export class RoomEncoreSearchCard extends RoomEncoreCardBase {
  private search: SearchModel | null = null;
  private searchFor: CardSession | null = null;
  private rev = 0;
  private pushed: MusicItem | null = null;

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
      return html`<re-music-detail .api=${session.api} .item=${this.pushed} .group=${this.group} .actions=${actions}
        @back=${() => { this.pushed = null; this.paint(); }}></re-music-detail>`;
    }
    const model = session ? this.model(session) : null;
    return html`<re-search .model=${model} .rev=${this.rev} .group=${this.group} .actions=${actions}
      @open=${(e: CustomEvent<unknown>) => this.onOpen(e)}></re-search>`;
  }
}

registerCard("roomencore-search", RoomEncoreSearchCard, "RoomEncore search", "Search music and play it in one speaker.");
