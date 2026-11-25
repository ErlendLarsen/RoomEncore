import { LitElement, css, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, Run } from "@roomencore/client";

type Api = Pick<ApiClient, "automationRuns">;
const SHOWN = 20;

function status(r: Run): string {
  if (r.ok) return r.error ? `Ran · ${r.error}` : "Ran";
  if (r.skipped) return `Skipped: ${r.skipped}`;
  return `Failed: ${r.error ?? "unknown error"}`;
}
const when = (at: number) => new Date(at * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The last runs of one automation, newest first, with why each ran, was skipped or failed. */
@customElement("re-run-log")
export class RunLog extends LitElement {
  static styles = css`
    h3 { margin: var(--s4) 0 var(--s2); font-size: 13px; font-weight: 500; color: var(--fg-2); text-transform: uppercase; letter-spacing: .04em; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s1); }
    li { display: flex; flex-wrap: wrap; gap: var(--s2); font-size: 13px; color: var(--fg-2); }
    .t { color: var(--fg); font-variant-numeric: tabular-nums; }
    p { margin: 0; font-size: 13px; color: var(--fg-2); }
  `;
  @property({ attribute: false }) api: Api | null = null;
  @property() automationId = "";
  @state() private runs: Run[] | null = null;
  @state() private failed = false;

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("automationId") || changed.has("api")) void this.load();
  }

  private async load() {
    const id = this.automationId;
    if (!this.api || !id) return;
    this.failed = false;
    this.runs = null;
    try {
      const runs = await this.api.automationRuns(id);
      if (id === this.automationId) this.runs = runs.slice(0, SHOWN);
    } catch { if (id === this.automationId) this.failed = true; }
  }

  render() {
    const body = this.failed ? html`<p>Couldn't load the run log.</p>`
      : !this.runs ? html``
      : !this.runs.length ? html`<p>No runs yet.</p>`
      : html`<ul>${this.runs.map((r) => html`<li><span class="t">${when(r.at)}</span> <span>${r.trigger}</span> <span>${status(r)}</span></li>`)}</ul>`;
    return html`<h3>Recent runs</h3>${body}`;
  }
}
