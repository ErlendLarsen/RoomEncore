import { html, type TemplateResult } from "lit";
import "../views/queue-view";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";
import { QueueHolder } from "./queue-holder";

const DEFAULT_HEIGHT = 420;

/** `custom:roomencore-queue`: one speaker's queue, always open, scrolling inside a fixed height. */
export class RoomEncoreQueueCard extends RoomEncoreCardBase {
  private queue = new QueueHolder(() => this.paint());
  private height = DEFAULT_HEIGHT;

  setConfig(config: CardConfig & { height?: number }) {
    const h = Number(config?.height);
    this.height = Number.isFinite(h) && h > 0 ? h : DEFAULT_HEIGHT;
    super.setConfig(config);
  }

  getCardSize() { return 6; }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.queue.dispose();
  }

  protected renderBody(): TemplateResult {
    this.queue.bind(this.session);
    this.queue.follow(this.group);
    return html`<re-queue inline open .group=${this.group} .model=${this.queue.model} .rev=${this.queue.rev}
      .actions=${this.session?.actions ?? null} style="height:${this.height}px"></re-queue>`;
  }
}

registerCard("roomencore-queue", RoomEncoreQueueCard, "RoomEncore queue", "One speaker's queue.");
