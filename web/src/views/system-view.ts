import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { HouseholdState } from "@roomencore/client";
import { shared } from "../shared";
import "./row-group";

type Sheet = "group" | "accounts" | "automations" | "party" | "pair-phone" | "settings";

/** System: speakers, accounts, automations, phones and app settings, as grouped rows that each open a sheet.
 *  Fires `open-sheet` with the sheet's name. */
@customElement("re-system")
export class SystemView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
  `];

  @property({ attribute: false }) state: HouseholdState | null = null;
  /** False in the Home Assistant card, which has no phone pairing. */
  @property({ type: Boolean }) pairing = true;

  private open(sheet: Sheet) {
    this.dispatchEvent(new CustomEvent("open-sheet", { detail: sheet, bubbles: true, composed: true }));
  }

  private row(sheet: Sheet, label: string, value = "") {
    return html`<re-row chevron data-sheet=${sheet} label=${label} value=${value || nothing} @click=${() => this.open(sheet)}></re-row>`;
  }

  private speakersValue() {
    if (!this.state) return "Loading speakers…";
    const n = Object.keys(this.state.speakers).length;
    return n === 0 ? "No speakers found yet." : `${n} ${n === 1 ? "speaker" : "speakers"}`;
  }

  render() {
    return html`
      <re-row-group heading="Speakers">${this.row("group", "Speakers and grouping", this.speakersValue())}</re-row-group>
      <re-row-group heading="Music">${this.row("accounts", "Accounts")}</re-row-group>
      <re-row-group heading="Automation">${this.row("automations", "Automations")}${this.row("party", "Party mode")}</re-row-group>
      ${this.pairing ? html`<re-row-group heading="Phones">${this.row("pair-phone", "Add a phone")}</re-row-group>` : nothing}
      <re-row-group heading="App">${this.row("settings", "Settings")}</re-row-group>`;
  }
}
