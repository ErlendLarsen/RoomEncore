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

  getCardSize() { return 1; }

  protected get pillName() { return this.config.name as string | undefined; }
  protected get hasButton() { return true; }
  protected onOwnSpeaker(speakerId: string) { startPill(this.pillName!, speakerId); }
  protected renderBody() { return html``; }
}

registerCard("roomencore-pill", RoomEncorePillCard, "RoomEncore speaker button", "One button that picks the speaker for linked cards.");
