import type { Group } from "@roomencore/client";
import { QueueModel } from "../queue-model";
import type { CardSession } from "./card-session";

export type HolderSession = Pick<CardSession, "api"> & { store: Pick<CardSession["store"], "subscribe"> };

/** Owns one card's QueueModel: a model per group, a `rev` that bumps when its data changes, resync on the group's
 *  queue_version and on the store's queue_changed events. `bind` a session, `follow` the resolved group, `dispose` on
 *  disconnect. Every card makes its own holder. */
export class QueueHolder {
  model: QueueModel | null = null;
  rev = 0;
  private session: HolderSession | null = null;
  private unlisten: (() => void) | null = null;

  constructor(private onChange: () => void) {}

  /** Idempotent. A different session (new connection) drops the model; null unbinds. */
  bind(session: HolderSession | null) {
    if (session?.store === this.session?.store && session?.api === this.session?.api) return;
    this.unlisten?.();
    this.unlisten = null;
    this.model = null;
    this.session = session;
    if (!session) return;
    this.unlisten = session.store.subscribe((e) => {
      if (e.type === "queue_changed") this.model?.onQueueChanged(e.group_id, e.queue_version);
    });
  }

  /** Idempotent. A new group id gets a new model; the same group is synced to its queue_version. */
  follow(group: Group | null) {
    if (!this.session || !group) return;
    if (this.model?.groupId !== group.id) {
      const m: QueueModel = new QueueModel(this.session.api, group.id, () => { if (this.model === m) { this.rev++; this.onChange(); } });
      this.model = m;
    }
    this.model.sync(group.queue_version);
  }

  dispose() { this.bind(null); }
}
