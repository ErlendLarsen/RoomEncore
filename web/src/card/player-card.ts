import { html, type TemplateResult } from "lit";
import type { Group, Speaker } from "@roomencore/client";
import "../views/room-player";
import { RoomEncoreNowPlayingCard } from "./now-playing-card";
import { registerCard } from "./base-card";

/** `custom:roomencore-player`: one room's player, with the now-playing card's sheets behind it. */
export class RoomEncorePlayerCard extends RoomEncoreNowPlayingCard {
  getCardSize() { return 3; }

  protected idle() { return null; } // the player stays, so the dashboard keeps no gap

  protected player(g: Group, speakers: Speaker[], expand: () => void): TemplateResult {
    return html`<re-room-player .group=${g} .speakers=${speakers} .speakerId=${this.speakerId} .actions=${this.session?.actions ?? null}
      @expand=${expand}></re-room-player>`;
  }
}

registerCard("roomencore-player", RoomEncorePlayerCard, "RoomEncore room player", "One room's player, with group and speaker volume.");
