import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { MediaItem, MusicItem } from "@roomencore/client";
import { icon } from "../icons";
import type { PinChoice } from "../pins";
import { parts, shared } from "../shared";

/** Sheet chrome and row styling, shared with the player menu. */
export const menuStyles = css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s2) calc(var(--sa-b) + var(--s2)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s2); }
    p { margin: 0; flex: 1; min-width: 0; padding: 0 var(--s3); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .go { width: 100%; justify-content: flex-start; gap: var(--s3); padding: 0 var(--s3); border-radius: var(--r-tile);
      font-size: 17px; --icon: 22px; }
  `;

export type MenuChoice = "play_now" | "next" | "end" | "playlist" | "save" | "album" | "artist" | "radio" | "rename" | "delete" | PinChoice;

/** Menu rows for a provider item: play rows when it plays, Save when its provider can save. A station only plays now. */
export function musicChoices(item: MusicItem, caps: string[]): MenuChoice[] {
  if (item.kind === "shelf") return []; // a folder only opens; its rows are the pin ones
  if (item.kind === "station") return item.playable ? ["play_now"] : [];
  const out: MenuChoice[] = item.playable ? ["play_now", "next", "end", "playlist"] : [];
  if (caps.includes("save")) out.push("save");
  return out;
}

/** The ref a playlist row stands for: a provider item's own, or the Sonos playlist id. */
export function playlistRef(item: MusicItem | MediaItem): string {
  return "ref" in item ? item.ref : `sonos:playlist:${item.id}`;
}

/** Rename and Delete rows: for a provider playlist the user may edit, and for any Sonos playlist. */
export function playlistChoices(item: MusicItem | MediaItem, caps: string[]): MenuChoice[] {
  if (item.kind !== "playlist") return [];
  if ("ref" in item) return item.editable && caps.includes("playlist_edit") ? ["rename", "delete"] : [];
  return item.service === "Sonos" ? ["rename", "delete"] : []; // a streaming service's playlist isn't ours to change
}

/** The ⋯ action sheet for one item. Which rows show is the owner's call (`choices`), so a station gets Play now alone.
 *  Fires `choose` (detail: MenuChoice) and `close`. */
@customElement("re-item-menu")
export class ItemMenu extends LitElement {
  static styles = [shared, parts, menuStyles];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  @property({ attribute: false }) choices: MenuChoice[] = [];
  /** The item's service, for its section rows. */
  @property() service = "";

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) this.renderRoot.querySelector<HTMLElement>(".go")?.focus();
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  private choose(c: MenuChoice) { this.dispatchEvent(new CustomEvent("choose", { detail: c, bubbles: true, composed: true })); }

  private row(c: MenuChoice, ico: Parameters<typeof icon>[0], label: string) {
    return this.choices.includes(c)
      ? html`<button class="go" role="menuitem" @click=${() => this.choose(c)}>${icon(ico)}${label}</button>` : nothing;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Actions for ${this.heading}"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><p class="muted">${this.heading}</p><button class="cancel" data-close @click=${this.close}>Cancel</button></div>
        <div class="scroll" role="menu">
          ${this.row("play_now", "play", "Play now")}${this.row("next", "playNext", "Play next")}
          ${this.row("end", "queue", "Add to queue")}${this.row("playlist", "plus", "Add to playlist")}
          ${this.row("save", "check", "Save to library")}
          ${this.row("pin_radio", "radio", "Add to Radio")}${this.row("unpin_radio", "remove", "Remove from Radio")}
          ${this.row("pin", "plus", `Add to ${this.service} section`)}${this.row("unpin", "remove", `Remove from ${this.service} section`)}
          ${this.row("album", "album", "View album")}${this.row("artist", "music", "View artist")}
          ${this.row("radio", "radio", "Start Radio")}
          ${this.row("rename", "edit", "Rename")}${this.row("delete", "remove", "Delete")}
        </div>
      </div>
    </div>`;
  }
}
