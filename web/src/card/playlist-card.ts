import { html, type TemplateResult } from "lit";
import type { MediaItem } from "@roomencore/client";
import "../views/playlist-view";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";

const PICK_STYLE = html`<style>
  .pick { display: block; width: 100%; min-height: 44px; padding: 0 var(--s4); text-align: left; font: inherit; color: var(--fg); background: none; border: 0; border-bottom: 1px solid var(--track); cursor: pointer; }
</style>`;

/** `custom:roomencore-playlist`: one playlist, ready to play on a speaker. With no `playlist` option it lists them to pick from. */
export class RoomEncorePlaylistCard extends RoomEncoreCardBase {
  private lists: MediaItem[] | null = null;
  private listsFor: CardSession | null = null;
  private picked: MediaItem | null = null;
  private listsError = false;

  setConfig(config: CardConfig & { playlist?: string }) {
    this.picked = null;
    super.setConfig(config);
  }

  getCardSize() { return 5; }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.listsFor = null;
    this.lists = null;
    this.listsError = false;
  }

  /** Playlists load once per session acquire. */
  private load(session: CardSession) {
    if (this.listsFor === session) return;
    this.listsFor = session;
    this.lists = null;
    this.listsError = false;
    session.api.playlists().then((l) => { if (this.listsFor === session) { this.lists = l; this.paint(); } },
      () => { if (this.listsFor === session) { this.listsError = true; this.paint(); } });
  }

  protected renderBody(): TemplateResult {
    const session = this.session;
    if (!session) return html``;
    this.load(session);
    if (this.listsError) {
      return html`<div class="note">Couldn't load playlists <button class="retry" @click=${() => { this.listsFor = null; this.listsError = false; this.paint(); }}>Try again</button></div>`;
    }
    if (!this.lists) return html`<div class="note">Loading playlists…</div>`;
    const wanted = (this.config as { playlist?: string }).playlist;
    let item = this.picked;
    if (wanted) {
      const w = String(wanted).toLowerCase();
      item = this.lists.find((p) => p.id.toLowerCase() === w || p.title.toLowerCase() === w) ?? null;
      if (!item) return html`<div class="note">Playlist not found: ${wanted}</div>`;
    }
    if (item) {
      return html`<re-playlist .api=${session.api} .item=${item} .group=${this.group} .actions=${session.actions}
        .noBack=${!!wanted} @back=${() => { if (!wanted) { this.picked = null; this.paint(); } }}></re-playlist>`;
    }
    if (!this.lists.length) return html`<div class="note">No playlists</div>`;
    return html`${PICK_STYLE}${this.lists.map((p) => html`<button class="pick" @click=${() => { this.picked = p; this.paint(); }}>${p.title}</button>`)}`;
  }
}

registerCard("roomencore-playlist", RoomEncorePlaylistCard, "RoomEncore playlist", "One playlist, ready to play on a speaker.");
