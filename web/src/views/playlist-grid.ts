import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { MediaItem } from "@roomencore/client";
import { artSrc } from "../art";
import { icon } from "../icons";
import { shared } from "../shared";

/** The house Library's playlist overview (decision 122): a grid of covers. Tapping a tile fires `open` (detail: the
 *  item); its round button fires `play` (detail: the item). */
@customElement("re-playlist-grid")
export class PlaylistGrid extends LitElement {
  static styles = [shared, css`
    :host { display: block; container-type: inline-size; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--s4) var(--s3); }
    @container (max-width: 400px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    /* The cover is as tall as the tile is wide, so 100cqw is its bottom edge: the play button sits in its corner. */
    .tile { position: relative; min-width: 0; container-type: inline-size; }
    .open { all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: var(--s2); width: 100%; }
    .open:focus-visible { outline: 2px solid var(--fg); outline-offset: 3px; border-radius: var(--r-tile); }
    .art { position: relative; display: grid; place-items: center; aspect-ratio: 1; border-radius: var(--r-tile);
      background: var(--track); color: var(--fg-2); overflow: hidden; --icon: 36px; }
    .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .name { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .play { position: absolute; right: var(--s2); top: calc(100cqw - 44px - var(--s2));
      width: 44px; height: 44px; border-radius: 50%; background: var(--fg); color: var(--bg); --icon: 20px;
      box-shadow: var(--shadow-play); }
  `];

  @property({ attribute: false }) items: MediaItem[] = [];

  private fire(type: string, item: MediaItem) {
    this.dispatchEvent(new CustomEvent(type, { detail: item, bubbles: true, composed: true }));
  }

  render() {
    return html`<div class="grid">${this.items.map((it) => html`<div class="tile">
      <button class="open" aria-label="Open ${it.title}" @click=${() => this.fire("open", it)}>
        <span class="art">${icon("music")}${it.art_url ? html`<img src=${artSrc(it.art_url)} alt="" loading="lazy"
          @error=${(e: Event) => (e.target as HTMLElement).remove()}>` : ""}</span>
        <span class="name">${it.title}</span>
      </button>
      ${it.queueable ? html`<button class="play" aria-label="Play ${it.title}" @click=${() => this.fire("play", it)}>${icon("play")}</button>` : ""}
    </div>`)}</div>`;
  }
}
