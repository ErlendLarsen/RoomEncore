import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { artSrc } from "../art";
import type { MusicItem, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon, type IconName } from "../icons";
import { shared } from "../shared";

/** Tile row shared by the shelves (`re-shelf`, `re-station-shelf`). */
export const shelfTiles = css`
    .row { display: grid; grid-auto-flow: column; grid-auto-columns: 136px; gap: var(--s3);
      overflow-x: auto; scroll-snap-type: x proximity; overscroll-behavior-x: contain; scrollbar-width: none;
      margin: 0 calc(-1 * var(--bleed, var(--s4))); padding: 0 var(--bleed, var(--s4)) var(--s1); scroll-padding: 0 var(--bleed, var(--s4)); }
    .row::-webkit-scrollbar { display: none; }
    .tile { scroll-snap-align: start; display: grid; gap: var(--s1); align-content: start; text-align: left;
      padding: 0; min-width: 0; font-size: 15px; }
    .tile i { position: relative; overflow: hidden; display: grid; place-items: center; width: 136px; height: 136px;
      border-radius: var(--r-tile); background: var(--track); color: var(--fg-2); --icon: 40px; }
    .tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .tile span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

/** A tile's cover: a glyph, with the art over it when there is some and it loads. */
export const tileArt = (url: string | null | undefined, glyph: IconName) => html`<i>${icon(glyph)}${url
  ? keyed(url, html`<img src=${artSrc(url)} alt="" loading="lazy" @error=${(e: Event) => (e.target as HTMLElement).remove()}>`) : nothing}</i>`;

/** One home shelf: a row of tiles. An album or listable playlist opens on tap and has a play button on its cover;
 *  a song or anything else playable plays now in the current speaker; the rest opens. Fires `toast` (detail: text) and `open` (detail: the item). */
@customElement("re-shelf")
export class ShelfView extends LitElement {
  static styles = [shared, shelfTiles, css`
    :host { display: block; }
    h2 { margin: var(--section-top, var(--s4)) 0 var(--s3); font-size: var(--section-title, 20px); font-weight: 600; letter-spacing: -.01em; }
    div.tile { position: relative; }
    .open { all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: var(--s1); min-width: 0; }
    .open:focus-visible { outline: 2px solid var(--fg); outline-offset: -2px; border-radius: var(--r-tile); }
    .play { position: absolute; right: var(--s2); top: calc(136px - 44px - var(--s2));
      width: 44px; height: 44px; border-radius: 50%; background: var(--fg); color: var(--bg); --icon: 20px;
      box-shadow: var(--shadow-play); }
  `];

  @property({ attribute: false }) shelf: Shelf | null = null;
  @property({ attribute: false }) groupId: string | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playRef"> | null = null;

  private fire<T>(type: string, detail: T) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private play(item: MusicItem) {
    if (!this.groupId || !this.actions) return this.fire("toast", "Choose a speaker first");
    const fail = () => this.fire("toast", "Couldn't play that. Try again.");
    this.fire("toast", this.actions.playRef(this.groupId, item, "play_now", fail));
  }

  private tile(it: MusicItem) {
    const art = html`${tileArt(it.art_url, it.kind === "album" ? "album" : it.kind === "station" ? "radio" : "music")}
      <span>${it.title}</span>`;
    if (!it.playable) return html`<button class="tile" @click=${() => this.fire("open", it)}>${art}</button>`;
    if (!it.browsable && !it.album_ref) return html`<button class="tile" @click=${() => this.play(it)}>${art}</button>`;
    return html`<div class="tile">
      <button class="open" aria-label="Open ${it.title}" @click=${() => this.fire("open", it)}>${art}</button>
      <button class="play" aria-label="Play ${it.title}" @click=${() => this.play(it)}>${icon("play")}</button>
    </div>`;
  }

  render() {
    const s = this.shelf;
    if (!s?.items.length) return nothing;
    return html`<h2>${s.title}</h2>
      <div class="row">${s.items.map((it) => this.tile(it))}</div>`;
  }
}
