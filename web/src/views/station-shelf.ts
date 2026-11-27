import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { MediaItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { shared } from "../shared";
import { shelfTiles } from "./shelf";

/** A titled row of stations. A tap plays now; a station is never queued. Fires `toast` (detail: text). */
@customElement("re-station-shelf")
export class StationShelf extends LitElement {
  static styles = [shared, shelfTiles, css`
    :host { display: block; }
    h2 { margin: var(--section-top, var(--s4)) 0 var(--s3); font-size: var(--section-title, 20px); font-weight: 600; letter-spacing: -.01em; }
  `];

  @property() heading = "";
  @property({ attribute: false }) items: MediaItem[] = [];
  @property({ attribute: false }) groupId: string | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playItem"> | null = null;

  private toast(text: string) {
    this.dispatchEvent(new CustomEvent("toast", { detail: text, bubbles: true, composed: true }));
  }

  private tap(item: MediaItem) {
    if (!this.groupId || !this.actions) return this.toast("Choose a speaker first");
    this.toast(this.actions.playItem(this.groupId, item, "play_now", () => this.toast("Couldn't play that. Try again.")));
  }

  render() {
    if (!this.items.length) return nothing;
    return html`<h2>${this.heading}</h2>
      <div class="row">${this.items.map((it) => html`<button class="tile" @click=${() => this.tap(it)}>
        ${it.art_url ? html`<img src=${it.art_url} alt="" loading="lazy">` : html`<i></i>`}
        <span>${it.title}</span></button>`)}</div>`;
  }
}
