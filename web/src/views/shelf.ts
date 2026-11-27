import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { MusicItem, Shelf } from "@roomencore/client";
import type { Actions } from "../actions";
import { shared } from "../shared";

/** Tile row shared by the shelves (`re-shelf`, `re-station-shelf`). */
export const shelfTiles = css`
    .row { display: grid; grid-auto-flow: column; grid-auto-columns: 136px; gap: var(--s3);
      overflow-x: auto; scroll-snap-type: x proximity; overscroll-behavior-x: contain; scrollbar-width: none;
      margin: 0 calc(-1 * var(--bleed, var(--s4))); padding: 0 var(--bleed, var(--s4)) var(--s1); scroll-padding: 0 var(--bleed, var(--s4)); }
    .row::-webkit-scrollbar { display: none; }
    .tile { scroll-snap-align: start; display: grid; gap: var(--s1); align-content: start; text-align: left;
      padding: 0; min-width: 0; font-size: 15px; }
    .tile img, .tile i { width: 136px; height: 136px; border-radius: var(--r-tile); object-fit: cover; background: var(--track); display: block; }
    .tile span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

/** One home shelf: a row of tiles. One tap plays a playable item now in the current speaker;
 *  anything else opens. Fires `toast` (detail: text) and `open` (detail: the item). */
@customElement("re-shelf")
export class ShelfView extends LitElement {
  static styles = [shared, shelfTiles, css`
    :host { display: block; }
    h2 { margin: var(--section-top, var(--s4)) 0 var(--s3); font-size: var(--section-title, 20px); font-weight: 600; letter-spacing: -.01em; }
  `];

  @property({ attribute: false }) shelf: Shelf | null = null;
  @property({ attribute: false }) groupId: string | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playRef"> | null = null;

  private fire<T>(type: string, detail: T) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private tap(item: MusicItem) {
    if (!item.playable) return this.fire("open", item);
    if (!this.groupId || !this.actions) return this.fire("toast", "Choose a speaker first");
    const fail = () => this.fire("toast", "Couldn't play that. Try again.");
    this.fire("toast", this.actions.playRef(this.groupId, item, "play_now", fail));
  }

  render() {
    const s = this.shelf;
    if (!s?.items.length) return nothing;
    return html`<h2>${s.title}</h2>
      <div class="row">${s.items.map((it) => html`<button class="tile" @click=${() => this.tap(it)}>
        ${it.art_url ? html`<img src=${it.art_url} alt="" loading="lazy">` : html`<i></i>`}
        <span>${it.title}</span></button>`)}</div>`;
  }
}
