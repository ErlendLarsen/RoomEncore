import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Scene } from "@roomencore/client";
import { icon } from "../icons";
import { shared } from "../shared";

/** A row of scene tiles: tap to play. With `canEdit`, each tile has Edit and the row ends with New scene.
 *  Fires `play-scene` and `edit-scene` (detail: scene id) and `new-scene`. */
@customElement("re-scenes")
export class ScenesShelf extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    h2 { margin: var(--section-top, var(--s4)) 0 var(--s3); font-size: var(--section-title, 20px); font-weight: 600; letter-spacing: -.01em; }
    .row { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(152px, 1fr); gap: var(--s2);
      overflow-x: auto; scroll-snap-type: x proximity; overscroll-behavior-x: contain; scrollbar-width: none;
      margin: 0 calc(-1 * var(--bleed, var(--s4))); padding: 0 var(--bleed, var(--s4)) var(--s1); scroll-padding: 0 var(--bleed, var(--s4)); }
    .row::-webkit-scrollbar { display: none; }
    .tile { position: relative; scroll-snap-align: start; border-radius: var(--r-tile); min-height: 72px; display: flex; }
    .go { flex: 1; min-width: 0; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px;
      padding: var(--s3); padding-right: 44px; text-align: left; border-radius: inherit; }
    .go b { font-size: 17px; font-weight: 500; letter-spacing: -.01em; max-width: 100%;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .go span { font-size: 13px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .edit { position: absolute; top: 0; right: 0; --icon: 18px; color: var(--fg-2); }
    .new { scroll-snap-align: start; min-height: 72px; border-radius: var(--r-tile); background: var(--track);
      font-size: 15px; font-weight: 500; --icon: 20px; padding: 0 var(--s3); }
    .new.quiet { min-height: 44px; margin-top: var(--s3); padding: 0 var(--s3) 0 var(--s2); border-radius: 999px;
      background: none; color: var(--fg-2); font-size: 15px; --icon: 18px; gap: var(--s1); }
  `];

  @property({ attribute: false }) scenes: Scene[] = [];
  @property({ type: Boolean }) canEdit = true;

  private fire(type: string, detail: string | null = null) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private sub(s: Scene) {
    const n = s.speakers.length;
    const speakers = `${n} ${n === 1 ? "speaker" : "speakers"}`;
    return s.source ? `${s.source.title} · ${speakers}` : speakers;
  }

  render() {
    if (!this.scenes.length) return this.canEdit
      ? html`<button class="new quiet" data-new @click=${() => this.fire("new-scene")}>${icon("plus")}New scene</button>`
      : nothing;
    return html`<h2>Scenes</h2>
      <div class="row">
        ${this.scenes.map((s) => html`<div class="tile glass">
          <button class="go" data-play aria-label="Play ${s.name}" @click=${() => this.fire("play-scene", s.id)}>
            <b>${s.name}</b><span class="muted">${this.sub(s)}</span></button>
          ${this.canEdit ? html`<button class="edit" data-edit aria-label="Edit ${s.name}"
            @click=${() => this.fire("edit-scene", s.id)}>${icon("edit")}</button>` : nothing}
        </div>`)}
        ${this.canEdit ? html`<button class="new" data-new @click=${() => this.fire("new-scene")}>${icon("plus")}New scene</button>` : nothing}
      </div>`;
  }
}
