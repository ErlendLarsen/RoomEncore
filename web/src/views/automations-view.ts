import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, Automation, Speaker, Scene } from "@roomencore/client";
import { summary } from "../automation-form";
import { icon } from "../icons";
import { TEMPLATES } from "../automation-templates";
import { parts, shared, retryFocus } from "../shared";

type Api = Pick<ApiClient, "automations" | "setAutomationEnabled" | "runAutomation" | "settings" | "setAwayMode">;

/** The automation list: on/off switch, one-line summary, last failure, run-now and edit.
 *  Fires `edit` (detail: the automation, or null for a blank new one), `new-from-template` (detail: a draft), `ran` and `close`. */
@customElement("re-automations")
export class AutomationsView extends LitElement {
  static styles = [shared, parts, css`
    .panel { max-height: calc(var(--card-h, 100dvh) * .88); display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) 0 0; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s2); flex: none; }
    .head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 var(--s4); flex: none; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .back { justify-self: start; padding: 0 var(--s2); margin-left: calc(-1 * var(--s2)); font-size: 17px; }
    .new { justify-self: end; padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .body { overflow-y: auto; overscroll-behavior: contain; padding: var(--s3) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .row { box-sizing: border-box; width: 100%; font: inherit; color: inherit; text-align: left; display: grid; grid-template-columns: auto 1fr auto; gap: var(--s3); align-items: center; padding: var(--s3);
      border-radius: var(--r-tile); background: rgb(var(--art) / .12); margin-bottom: var(--s2); }
    .text { min-width: 0; text-align: left; display: grid; gap: 2px; padding: 0; min-height: 44px; align-content: center; }
    .name { font-size: 17px; }
    .sum { font-size: 13px; color: var(--fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .fail { font-size: 13px; color: var(--danger); }
    .run { width: 44px; border-radius: 999px; --icon: 18px; }
    .empty { margin: var(--s5) 0; text-align: center; }
    .retry { width: 100%; }
    label .sum { white-space: normal; }
    .away-note { margin: var(--s1) 0 0; font-size: 13px; color: var(--fg-2); text-align: center; }
    .err { margin: 0 0 var(--s2); font-size: 13px; color: var(--danger); }
    .hint { margin: var(--s4) 0 0; font-size: 13px; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) scenes: Scene[] = [];
  @state() private list: Automation[] | null = null;
  @state() private failed = false;
  @state() private away = false;
  @state() private error = "";
  @state() private choosing = false;

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.choosing = false; void this.refresh(); }
  }

  /** Reload (also called by the app on `automations_changed`). */
  async refresh() {
    if (!this.api) return;
    this.failed = false;
    try { this.list = await this.api.automations(); } catch { this.failed = !this.list; }
    try { this.away = (await this.api.settings()).away_mode ?? false; } catch { /* keep what we have */ }
  }

  private async setAway(enabled: boolean) {
    this.error = "";
    try { this.away = (await this.api!.setAwayMode(enabled)).away_mode; }
    catch { this.error = "Couldn't change away mode."; await this.refresh(); }
  }

  /** The current list, for pickers elsewhere. */
  get automations() { return this.list ?? []; }

  private fire(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  private close = () => this.fire("close");

  private async toggle(a: Automation) {
    try {
      const next = await this.api!.setAutomationEnabled(a.id, !a.enabled);
      this.list = this.automations.map((x) => (x.id === a.id ? next : x));
    } catch { this.requestUpdate(); }
  }

  private async run(a: Automation) {
    try { await this.api!.runAutomation(a.id); this.fire("ran", a); } catch { /* the ran event over WS reports failures */ }
  }

  private row(a: Automation) {
    const fail = a.last_run && !a.last_run.ok ? a.last_run.error ?? "Last run failed" : "";
    return html`<div class="row" data-automation=${a.id}>
      <input type="checkbox" class="switch" aria-label="Enabled" .checked=${a.enabled} ?disabled=${!this.canEdit}
        @change=${() => this.toggle(a)} />
      <button class="text" data-edit ?disabled=${!this.canEdit} @click=${() => this.fire("edit", a)}>
        <span class="name">${a.name}</span>
        <span class="sum">${summary(a, this.speakers, this.scenes)}</span>
        ${fail ? html`<span class="fail">${fail}</span>` : nothing}
      </button>
      <button class="run" data-run aria-label="Run ${a.name} now" @click=${() => this.run(a)}>${icon("play")}</button>
    </div>`;
  }

  /** Open/close the chooser and keep keyboard focus on what replaced the pressed button. */
  private async setChoosing(on: boolean) {
    this.choosing = on;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(on ? "[data-blank]" : "[data-new]")?.focus();
  }

  private pick(name: string, detail: unknown) { this.choosing = false; this.fire(name, detail); }

  private chooser() {
    return html`<div class="body" data-chooser>
      <button class="row" data-blank @click=${() => this.pick("edit", null)}>
        <span></span><span class="text"><span class="name">Blank</span><span class="sum">Start from scratch.</span></span><span></span></button>
      ${TEMPLATES.map((t) => html`<button class="row" data-template=${t.id}
        @click=${() => this.pick("new-from-template", t.build({ speakers: this.speakers, scenes: this.scenes }))}>
        <span></span><span class="text"><span class="name">${t.name}</span><span class="sum">${t.blurb}</span></span><span></span></button>`)}
    </div>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Automations"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && (this.choosing ? this.setChoosing(false) : this.close())}>
        <div class="grip"></div>
        <div class="head">
          ${this.choosing
            ? html`<button class="back" data-cancel @click=${() => this.setChoosing(false)}>Cancel</button>`
            : html`<button class="back" @click=${this.close}>Done</button>`}
          <h2>${this.choosing ? "New automation" : "Automations"}</h2>
          ${this.canEdit && !this.choosing ? html`<button class="new" data-new @click=${() => this.setChoosing(true)}>New</button>` : html`<span></span>`}
        </div>
        ${this.away ? html`<p class="away-note" data-away>Away — automations paused</p>` : nothing}
        ${this.choosing ? this.chooser() : html`<div class="body">
          <label class="row"><input type="checkbox" class="switch" name="away" aria-label="Away mode"
              .checked=${live(this.away)} ?disabled=${!this.canEdit}
              @change=${(e: Event) => void this.setAway((e.target as HTMLInputElement).checked)} />
            <span class="text"><span class="name">Away mode</span>
              <span class="sum">Pauses all automations. Run now still works.</span></span><span></span></label>
          ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}
          ${this.failed ? html`<p class="muted empty" role="alert">Couldn't load your automations.</p>
              <button class="retry" data-retry @click=${(e: Event) => { retryFocus(e); void this.refresh(); }}>Try again</button>`
            : !this.list ? html`<p class="muted empty">Loading…</p>`
            : this.list.length ? this.list.map((a) => this.row(a))
            : html`<p class="muted empty">No automations yet.</p>`}
          <p class="muted hint">Each automation can also be run from iPhone Shortcuts:
            POST /api/v1/automations/&lt;id&gt;/run with your token.</p>
        </div>`}
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-automations": AutomationsView } }
