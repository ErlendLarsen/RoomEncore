import { html, nothing } from "lit";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import type { QueueModel } from "../queue-model";
import { cover } from "./bits";

const SHOWN = 3;

export const clearQueue = (actions: Actions | null, groupId: string, model: QueueModel | null) => {
  if (!actions || !confirm("Clear the queue? This can't be undone.")) return;
  void actions.clearQueue(groupId).then(() => model?.reload());
};

/** Home's "Up next" while a station or episode plays: the waiting queue, to resume or clear. Nothing when empty. */
export const yourQueue = (g: Group, q: QueueModel, actions: Actions | null, open: () => void) => {
  const at = g.resume_position ?? 0;
  const from = Math.max(0, Math.min(at, (q.total || at + 1) - 1));
  q.ensure(from, from + SHOWN);
  if (!q.total) return nothing;
  const items = Array.from({ length: SHOWN }, (_, i) => q.item(from + i)).filter((i) => i !== undefined);
  return html`<section class="yours panel glass" aria-label="Your queue">
    <h2>Your queue</h2>
    <button class="yours-list" aria-label="Open queue" style="display:grid;width:100%;text-align:left;justify-items:stretch" @click=${open}>
      ${items.map((i) => html`<div style="display:flex;gap:var(--s3);align-items:center;padding:var(--s1) 0;min-width:0">
        <div style="width:40px;flex:none">${cover(i.track)}</div>
        <div style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i.track.title}</div>
      </div>`)}
    </button>
    <div style="display:flex;gap:var(--s2);padding-top:var(--s2)">
      <button class="glass" data-resume style="padding:0 var(--s4)" @click=${() => actions?.resumeQueue(g.id)}>Resume</button>
      <button class="glass" data-clear style="padding:0 var(--s4)" @click=${() => clearQueue(actions, g.id, q)}>Clear</button>
    </div>
  </section>`;
};
