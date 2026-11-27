import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { EnqueueMode, Group, MediaItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { shared } from "../shared";
import "./media-row";

/** The wide layout's third column: a heading and one `re-media-row` per item. Fires `toast`; `more` bubbles to the app.
 *  The heading is `heading`, not `title`, so the browser doesn't show it as a tooltip. */
@customElement("re-spare-column")
export class SpareColumn extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    h2 { margin: 0 0 var(--s2); font-size: 20px; font-weight: 600; letter-spacing: -.01em; }
  `];
  @property() heading = "";
  @property({ attribute: false }) items: MediaItem[] = [];
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;

  private toast(text: string) { this.dispatchEvent(new CustomEvent("toast", { detail: text, bubbles: true, composed: true })); }

  private add(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.toast("Choose a speaker first");
    this.toast(this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode,
      () => this.toast("Couldn't add that. Try again.")));
  }

  render() {
    if (!this.items.length) return nothing;
    return html`<h2>${this.heading}</h2>${this.items.map((it) => html`
      <re-media-row .item=${it} @play=${(e: Event) => this.add(e, "play_now")}
        @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`)}`;
  }
}
declare global { interface HTMLElementTagNameMap { "re-spare-column": SpareColumn } }
