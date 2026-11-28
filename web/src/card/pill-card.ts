import { html } from "lit";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";
import type { HassLike } from "./ha-transport";
import { startPill } from "./pill-store";

/** `custom:roomencore-pill`: only the speaker button; cards with `pill: <name>` follow it. */
export class RoomEncorePillCard extends RoomEncoreCardBase {
  static getStubConfig(hass: HassLike): CardConfig { return { name: "main", ...RoomEncoreCardBase.getStubConfig(hass) }; }

  setConfig(config: CardConfig) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (typeof config.name !== "string" || !config.name) throw new Error("name is required");
    super.setConfig({ ...config, pill: undefined });
  }

  private announced = "";

  getCardSize() { return 1; }

  protected get pillName() { return this.config.name as string | undefined; }
  protected get hasButton() { return true; }
  protected onOwnSpeaker(speakerId: string) {
    const start = `${this.pillName} ${speakerId}`;
    if (start === this.announced) return; // only a change of its own: two cards sharing a name would answer each other for ever
    this.announced = start;
    startPill(this.pillName!, speakerId);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.announced = "";
  }
  protected renderBody() { return html``; }
}

registerCard("roomencore-pill", RoomEncorePillCard, "RoomEncore speaker button", "One button that picks the speaker for linked cards.");
