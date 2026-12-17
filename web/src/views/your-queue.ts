import { css, html, nothing } from "lit";
import type { Group } from "@roomencore/client";
import type { Actions } from "../actions";
import type { QueueModel } from "../queue-model";
import { cover } from "./bits";

const SHOWN = 3;

export const clearQueue = (actions: Actions | null, groupId: string, model: QueueModel | null) => {
  if (!actions || !confirm("Clear the queue? This can't be undone.")) return;
  void actions.clearQueue(groupId).then(() => model?.reload());
};

export const yourQueueStyles = css`
  .yours { display: grid; gap: var(--s2); padding: var(--s3) var(--s4) var(--s4); }
  .yours h2 { margin: 0; font-size: 17px; font-weight: 600; }
  .yours-list { display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; gap: 0; text-align: left; }
  .yr { display: flex; gap: var(--s3); align-items: center; min-height: 52px; }
  .yr .art { width: 40px; height: 40px; --icon: 16px; }
  .yr .t { flex: 1; min-width: 0; }
  .yr b, .yr small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .yr b { font-weight: 600; }
  .yr small { font-size: 13px; color: var(--fg-2); }
  .yours-actions { display: flex; gap: var(--s2); }
  .yours-actions button { padding: 0 var(--s4); border-radius: 999px; background: var(--track); box-shadow: none; }
`;

/** Home's "Up next" while a station or episode plays: the waiting queue, to resume or clear. Nothing when empty. */
export const yourQueue = (g: Group, q: QueueModel, actions: Actions | null, open: () => void) => {
  const at = g.resume_position ?? 0;
  const from = Math.max(0, Math.min(at, (q.total || at + 1) - 1));
  q.ensure(from, from + SHOWN);
  if (!q.total) return nothing;
  const items = Array.from({ length: SHOWN }, (_, i) => q.item(from + i)).filter((i) => i !== undefined);
  return html`<section class="yours panel glass" aria-label="Your queue">
    <h2>Your queue</h2>
    <button class="yours-list" aria-label="Open queue" @click=${open}>
      ${items.map((i) => html`<div class="yr">${cover(i.track)}
        <div class="t"><b>${i.track.title}</b><small>${i.track.artist ?? ""}</small></div>
      </div>`)}
    </button>
    <div class="yours-actions">
      <button data-resume @click=${() => actions?.resumeQueue(g.id)}>Resume</button>
      <button data-open @click=${open}>Show all (${q.total})</button>
      <button data-clear @click=${() => clearQueue(actions, g.id, q)}>Clear</button>
    </div>
  </section>`;
};
