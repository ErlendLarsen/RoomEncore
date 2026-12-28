import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { icon, type IconName } from "../icons";
import type { PlayerMenuId, PlayerMenuItem } from "../player-menu";
import { parts, shared } from "../shared";
import { menuStyles } from "./item-menu";

const ICONS: Record<PlayerMenuId, IconName> = { crossfade: "crossfade", sleep: "moon", eq: "sliders", playlist: "plus", album: "album", artist: "music", radio: "radio" };

/** The player's "…" menu: one row per item. Fires `choose` (detail: PlayerMenuId) and `close`. */
@customElement("re-player-menu")
export class PlayerMenu extends LitElement {
  static styles = [shared, parts, menuStyles, css`
    .val { margin-left: auto; font-size: 15px; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  @property({ attribute: false }) items: PlayerMenuItem[] = [];

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) this.renderRoot.querySelector<HTMLElement>(".go")?.focus();
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private row(i: PlayerMenuItem) {
    const check = i.checked !== undefined;
    return html`<button class="go" data-menu=${i.id} role=${check ? "menuitemcheckbox" : "menuitem"}
      aria-checked=${check ? String(i.checked) : nothing}
      @click=${() => this.dispatchEvent(new CustomEvent("choose", { detail: i.id, bubbles: true, composed: true }))}>
      ${icon(ICONS[i.id])}${i.label}${i.value ? html`<span class="val muted">${i.value}</span>` : nothing}</button>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="More for ${this.heading}"
        @keydown=${(e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); this.close(); } }}>
        <div class="grip"></div>
        <div class="head"><p class="muted">${this.heading}</p><button class="cancel" data-close @click=${this.close}>Cancel</button></div>
        <div class="scroll" role="menu">${this.items.map((i) => this.row(i))}</div>
      </div>
    </div>`;
  }
}
