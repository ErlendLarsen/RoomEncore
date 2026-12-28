import { html, type TemplateResult } from "lit";
import { type HeldOrder, speakerPanel, speakerPanelStyles } from "../views/speaker-panel";
import { registerCard, RoomEncoreCardBase } from "./base-card";

const STYLE = html`<style>
  ${speakerPanelStyles.cssText}
  /* Too narrow for a status beside the name: the name alone, not one clipped letter of a song. */
  @container (max-width: 260px) { .spk .who small { display: none; } }
  .box { container-type: inline-size; margin: var(--s2); padding: var(--s4); border-radius: 22px; background: var(--glass); box-shadow: var(--shadow-glass);
    --font-display: var(--font); --spk-bg: var(--track); --spk-fill: var(--track); }
  .box button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; display: grid; place-items: center; flex: none; }
  .box button:disabled { cursor: default; opacity: .5; }
  .box svg { width: 18px; height: 18px; }
  .spk .v { font-weight: 300; font-variant-numeric: tabular-nums; }
  .all .num { font-variant-numeric: tabular-nums; }
</style>`;

/** `custom:roomencore-volume`: the dashboard's speaker panel as a card, around one group. */
export class RoomEncoreVolumeCard extends RoomEncoreCardBase {
  private order: HeldOrder = {};

  getCardSize() { return 1 + Object.keys(this.state?.speakers ?? {}).length; }

  protected renderBody(): TemplateResult {
    const s = this.state!;
    // Stay on this speaker; if it leaves, follow the new coordinator, so the card stays on the group being edited.
    return html`${STYLE}<div class="box">${speakerPanel(s, this.group, this.session?.actions ?? null, (req) => {
      const own = this.speakerId;
      this.follow(own && [req.coordinatorId, ...req.memberIds].includes(own) ? own : req.coordinatorId);
    }, this.order)}</div>`;
  }
}

registerCard("roomencore-volume", RoomEncoreVolumeCard, "RoomEncore speaker volumes", "Every speaker's volume, with grouping.");
