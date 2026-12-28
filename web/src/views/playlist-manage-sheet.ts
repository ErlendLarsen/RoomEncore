import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { parts, shared } from "../shared";

/** The confirm text for deleting a playlist. Spotify only unfollows. */
export function deleteMessage(title: string, provider: string): string {
  return provider === "spotify"
    ? `Remove "${title}" from your Spotify library? Others who follow it keep it.`
    : `Delete "${title}"? This can't be undone.`;
}

/** Name a new playlist, rename one, or confirm deleting one. Fires `submit` (detail: the trimmed name, "" for delete) and `close`. */
@customElement("re-playlist-manage-sheet")
export class PlaylistManageSheet extends LitElement {
  static styles = [shared, parts, css`
    .panel { display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0;
      padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }    .ask { margin: var(--s4) var(--s2); font-size: 17px; }
    form, .row { display: flex; gap: var(--s2); margin-top: var(--s3); }
    .row { justify-content: flex-end; }
    .head { min-height: 44px; }
    .row [data-keep] { padding: 0 var(--s4); border-radius: 999px; background: var(--track); }
    input { flex: 1; min-width: 0; box-sizing: border-box; height: 44px; padding: 0 var(--s4); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none; }
    .go { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--fg); color: var(--bg); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() mode: "create" | "rename" | "delete" = "create";
  @property() heading = "";
  /** The name the field starts with. */
  @property() value = "";
  /** The delete text. */
  @property() message = "";
  @state() private name = "";

  protected willUpdate(changed: Map<string, unknown>) {
    if ((changed.has("open") && this.open) || changed.has("value")) this.name = this.value;
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      this.renderRoot.querySelector<HTMLElement>(this.mode === "delete" ? "[data-confirm]" : "input")?.focus();
    }
  }

  private fire(n: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(n, { detail, bubbles: true, composed: true })); }
  private close = () => this.fire("close");

  private submit(e: Event) {
    e.preventDefault();
    const n = this.name.trim();
    if (n) this.fire("submit", n);
  }

  private body() {
    if (this.mode === "delete") {
      return html`<p class="ask">${this.message}</p>
        <div class="row"><button data-keep @click=${this.close}>Cancel</button>
          <button class="go" data-confirm @click=${() => this.fire("submit", "")}>Delete</button></div>`;
    }
    return html`<form @submit=${(e: Event) => this.submit(e)}>
      <input type="text" placeholder="Playlist name" aria-label="Playlist name" enterkeyhint="done" autocomplete="off"
        .value=${this.name} @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
      <button class="go" type="submit" ?disabled=${!this.name.trim()}>${this.mode === "create" ? "Create" : "Save"}</button>
    </form>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label=${this.heading}
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>${this.heading}</h2>
          ${this.mode === "delete" ? nothing : html`<button class="cancel" @click=${this.close}>Cancel</button>`}</div>
        ${this.open ? this.body() : nothing}
      </div>
    </div>`;
  }
}
