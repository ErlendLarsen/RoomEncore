import { html, type TemplateResult } from "lit";
import "../views/mini-player";
import "../views/now-playing";
import "../views/queue-view";
import { registerCard, RoomEncoreCardBase } from "./base-card";
import { QueueHolder } from "./queue-holder";

type Sheet = "player" | "queue" | null;

/** `custom:roomencore-now-playing`: a mini player for one speaker that expands to now playing and the queue. */
export class RoomEncoreNowPlayingCard extends RoomEncoreCardBase {
  private queue = new QueueHolder(() => this.paint());
  private sheet: Sheet = null;
  private queueUsed = false; // the queue model is created lazily, when the queue sheet first opens

  getCardSize() { return 2; }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.queue.dispose();
  }

  private open(sheet: Sheet) {
    this.sheet = sheet;
    if (sheet === "queue") this.queueUsed = true;
    this.paint();
  }

  protected renderBody(): TemplateResult {
    const g = this.group!;
    if (!g.track) {
      const speaker = this.config.speaker ?? this.state?.speakers[g.coordinator_id]?.name ?? g.name;
      return html`<div class="note">Nothing playing in ${speaker}</div>`;
    }
    if (this.queueUsed) {
      // Safe on every paint: bind and follow are idempotent (same session and group change nothing).
      this.queue.bind(this.session);
      this.queue.follow(g);
    }
    const speakers = g.member_ids.map((id) => this.state?.speakers[id]).filter((r) => r !== undefined);
    const actions = this.session?.actions ?? null;
    return html`<re-mini-player .group=${g} .actions=${actions} @expand=${() => this.open("player")} @queue=${() => this.open("queue")}></re-mini-player>
      <re-now-playing .open=${this.sheet === "player"} .group=${g} .speakers=${speakers} .actions=${actions}
        .queue=${this.queue.model} .rev=${this.queue.rev} @close=${() => this.open(null)} @queue=${() => this.open("queue")}></re-now-playing>
      <re-queue .open=${this.sheet === "queue"} .group=${g} .model=${this.queue.model} .rev=${this.queue.rev}
        .actions=${actions} @close=${() => this.open(null)}></re-queue>`;
  }
}

registerCard("roomencore-now-playing", RoomEncoreNowPlayingCard, "RoomEncore now playing", "What one speaker is playing.");
