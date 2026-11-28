import { html, type TemplateResult } from "lit";
import { sortedSpeakers, speakerPanel, speakerPanelStyles } from "../views/speaker-panel";
import { registerCard, RoomEncoreCardBase } from "./base-card";

const STYLE = html`<style>
  ${speakerPanelStyles.cssText}
  .box { margin: var(--s2); padding: var(--s4); border-radius: 22px; background: var(--glass); box-shadow: var(--shadow-glass);
    --font-display: var(--font); --spk-bg: var(--track); --spk-fill: var(--track); }
  .box button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; display: grid; place-items: center; flex: none; }
  .box button:disabled { cursor: default; opacity: .5; }
  .box svg { width: 18px; height: 18px; }
  .spk .v { font-weight: 300; font-variant-numeric: tabular-nums; }
  .all .num { font-variant-numeric: tabular-nums; }
</style>`;

/** `custom:roomencore-volume`: the dashboard's speaker panel as a card, around one group. */
export class RoomEncoreVolumeCard extends RoomEncoreCardBase {
  getCardSize() { return 1 + Object.keys(this.state?.speakers ?? {}).length; }

  protected renderBody(): TemplateResult {
    const s = this.state!;
    // Follow the new coordinator, so the card stays on the group being edited even when its own speaker leaves.
    return html`${STYLE}<div class="box">${speakerPanel(s, this.group, this.session?.actions ?? null, (req) => this.follow(req.coordinatorId))}</div>`;
  }
}

registerCard("roomencore-volume", RoomEncoreVolumeCard, "RoomEncore speaker volumes", "Every speaker's volume, with grouping.");
