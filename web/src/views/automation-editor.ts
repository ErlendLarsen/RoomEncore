import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, Automation, AutomationDraft, Catalog, CatalogType, MediaItem, Speaker, Scene, Step, TestResult } from "@roomencore/client";
import { defaultConfig } from "../automation-form";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import "./run-log";
import { conditionsLine, testLine } from "./test-result";
import { fieldInput, type Choices } from "./step-fields";

type Api = Pick<ApiClient, "automationCatalog" | "favorites" | "playlists" | "createAutomation" | "updateAutomation" | "deleteAutomation" | "automationRuns"
  | "duplicateAutomation" | "testAutomation">;
type Section = "triggers" | "conditions" | "actions";
const SECTIONS: { key: Section; title: string; add: string }[] = [
  { key: "triggers", title: "When", add: "Add a trigger" },
  { key: "conditions", title: "Only if", add: "Add a condition" },
  { key: "actions", title: "Do", add: "Add an action" },
];
/** Filled in by the playlist picker, never typed. */
const HIDDEN = new Set(["playlist_title"]);

/** Create or edit an automation: name, then When / Only if / Do, each step a type dropdown plus its fields from the
 *  server's catalog. Fires `saved` and `close`. */
@customElement("re-automation-editor")
export class AutomationEditor extends LitElement {
  static styles = [shared, parts, css`
    .panel { max-height: 88dvh; display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) 0 0; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s2); flex: none; }
    .head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 var(--s4); flex: none; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .cancel { justify-self: start; padding: 0 var(--s2); margin-left: calc(-1 * var(--s2)); font-size: 17px; }
    .save { justify-self: end; padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .body { overflow-y: auto; overscroll-behavior: contain; padding: var(--s3) var(--s4) calc(var(--sa-b) + var(--s4)); }
    h3 { margin: var(--s4) 0 var(--s2); font-size: 13px; font-weight: 500; color: var(--fg-2); text-transform: uppercase; letter-spacing: .04em; }
    input[type=text], input[type=time], input[type=number], select { box-sizing: border-box; width: 100%; min-height: 44px;
      padding: 0 var(--s3); border: 0; border-radius: 12px; background: var(--track); color: var(--fg); font: inherit; font-size: 16px;
      -webkit-appearance: none; appearance: none; }
    .step { display: grid; gap: var(--s2); padding: var(--s3); border-radius: var(--r-tile); background: rgb(var(--art) / .12); margin-bottom: var(--s2); }
    .top { display: flex; gap: var(--s2); align-items: center; }
    .rm { flex: none; width: 44px; border-radius: 999px; --icon: 18px; color: var(--fg-2); }
    .f { display: grid; gap: var(--s1); font-size: 13px; color: var(--fg-2); }
    .chips { display: flex; flex-wrap: wrap; gap: var(--s1); }
    .chip { display: inline-flex; align-items: center; gap: var(--s1); min-height: 36px; padding: 0 var(--s3); border-radius: 999px;
      background: var(--track); color: var(--fg); font-size: 15px; cursor: pointer; }
    .chip:has(:checked) { background: var(--fg); color: var(--bg); }
    .chip input { position: absolute; opacity: 0; pointer-events: none; }
    .day { min-height: 36px; padding: 0 var(--s3); border-radius: 999px; background: var(--track); font-size: 15px; }
    .day[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    .switch { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
    .add { color: var(--fg-2); }
    .warn { margin: 0; font-size: 13px; color: var(--fg-2); }
    .danger { margin-top: var(--s5); display: flex; gap: var(--s2); }
    .del { flex: 1; border-radius: 999px; font-size: 15px; font-weight: 500; color: var(--danger); background: var(--track); }
    .del[data-confirm] { background: var(--danger); color: var(--bg); }
    .tools { margin-top: var(--s4); display: flex; gap: var(--s2); align-items: center; }
    .tool { padding: 0 var(--s4); min-height: 44px; border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .note, .result { margin: var(--s2) 0 0; font-size: 13px; color: var(--fg-2); }
    .keep { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; background: var(--track); }
    .err { margin: var(--s3) 0 0; font-size: 13px; color: var(--danger); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) automation: Automation | null = null;
  /** Prefill for a new automation (ignored when `automation` is set). */
  @property({ attribute: false }) template: AutomationDraft | null = null;
  @property({ attribute: false }) automations: Automation[] = [];
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) scenes: Scene[] = [];
  @property({ attribute: false }) api: Api | null = null;
  @property({ type: Boolean }) hasLocation = true;
  @state() private catalog: Catalog | null = null;
  @state() private name = "";
  @state() private steps: Record<Section, Step[]> = { triggers: [], conditions: [], actions: [] };
  @state() private favs: MediaItem[] = [];
  @state() private lists: MediaItem[] = [];
  @state() private confirming = false;
  @state() private busy = false;
  @state() private error = "";
  @state() private testing = false;
  @state() private tested: string[] = [];

  willUpdate(changed: Map<string, unknown>) {
    if ((changed.has("open") || changed.has("automation") || changed.has("template")) && this.open) void this.reset();
    else if ((changed.has("name") || changed.has("steps")) && !this.testing) this.tested = [];  // stale once edited
  }

  private async reset() {
    const a = this.automation, src = a ?? this.template;
    this.name = src?.name ?? "";
    this.steps = { triggers: (src?.triggers ?? []).map((s) => ({ ...s })), conditions: (src?.conditions ?? []).map((s) => ({ ...s })),
      actions: (src?.actions ?? []).map((s) => ({ ...s })) };
    this.confirming = false; this.busy = false; this.error = ""; this.testing = false; this.tested = [];
    const api = this.api;
    if (!api) return;
    try {
      this.catalog ??= await api.automationCatalog();
      if (!a && !this.steps.triggers.length && this.catalog.triggers[0])
        this.steps = { ...this.steps, triggers: [defaultConfig(this.catalog.triggers[0].type, this.catalog.triggers)] };
    } catch { this.error = "Couldn't load the automation options."; }
    try {
      const [favs, lists] = await Promise.all([api.favorites(), api.playlists()]);
      this.favs = favs ?? []; this.lists = lists ?? [];
    } catch { /* pickers stay empty */ }
  }

  private fire(name: string) { this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true })); }
  private close = () => this.fire("close");

  private setSteps(k: Section, list: Step[]) { this.steps = { ...this.steps, [k]: list }; }
  private patch(k: Section, i: number, p: Record<string, unknown>) {
    const next = { ...this.steps[k][i]!, ...p };
    for (const [key, v] of Object.entries(p)) if (v === undefined) delete next[key];
    this.setSteps(k, this.steps[k].map((s, j) => (j === i ? next : s)));
  }

  private draft(): AutomationDraft | null {
    const name = this.name.trim();
    if (!name || !this.steps.triggers.length || !this.steps.actions.length) return null;
    const all = [...this.steps.triggers, ...this.steps.conditions, ...this.steps.actions];
    if (all.some((s) => Object.values(s).some((v) => v === null || v === ""))) return null; // a picker left unset
    const d: AutomationDraft = { name, ...this.steps };
    if (this.automation?.cooldown_s != null) d.cooldown_s = this.automation.cooldown_s;
    return d;
  }

  private async run(call: (api: Api) => Promise<unknown>, failure: string) {
    if (!this.api || this.busy) return;
    this.busy = true; this.error = "";
    try { await call(this.api); this.fire("saved"); this.close(); } catch (e) {
      const err = e as { status?: number; message?: string };
      this.error = err.status === 400 && err.message ? err.message : failure;
    } finally { this.busy = false; }
  }

  private save() {
    const d = this.draft(), id = this.automation?.id;
    if (d) void this.run((api) => (id ? api.updateAutomation(id, d) : api.createAutomation(d)), "Couldn't save the automation. Try again.");
  }

  private async duplicate() {
    const id = this.automation?.id, api = this.api;
    if (!id || !api || this.busy) return;
    this.busy = true; this.error = "";
    try {
      const copy = await api.duplicateAutomation(id);
      this.dispatchEvent(new CustomEvent("duplicated", { detail: copy, bubbles: true, composed: true }));
    } catch (e) {
      const err = e as { status?: number; message?: string };
      this.error = err.status === 400 && err.message ? err.message : "Couldn't duplicate the automation. Try again.";
    } finally { this.busy = false; }
  }

  private async testNow() {
    const d = this.draft(), api = this.api, id = this.automation?.id;
    if (!d || !api || this.testing) return;
    this.testing = true; this.tested = [];
    try {
      const r: TestResult = await api.testAutomation(id ? { ...d, id } : d);
      this.tested = [testLine(r), conditionsLine(r)].filter((l): l is string => !!l);
    } catch (e) {
      const err = e as { status?: number; message?: string };
      this.tested = [err.status === 400 && err.message ? err.message : "Couldn't run the test."];
    } finally { this.testing = false; }
  }

  private askDelete() {
    const id = this.automation?.id;
    if (!this.confirming) { this.confirming = true; return; }
    if (id) void this.run((api) => api.deleteAutomation(id), "Couldn't delete the automation. Try again.");
  }

  private choices(): Choices {
    const speakers = [...this.speakers].sort((a, b) => a.name.localeCompare(b.name));
    return { speakers, scenes: this.scenes, media: [...this.favs, ...this.lists], playlists: this.lists,
      automations: this.automations.filter((a) => a.id !== this.automation?.id) };
  }

  private step(k: Section, types: CatalogType[], s: Step, i: number, c: Choices) {
    const spec = types.find((t) => t.type === s.type);
    return html`<div class="step" data-step="${k}.${i}">
      <div class="top">
        <select name="type" aria-label="Type" @change=${(e: Event) => {
          const list = [...this.steps[k]]; list[i] = defaultConfig((e.target as HTMLSelectElement).value, types); this.setSteps(k, list);
        }}>${spec ? nothing : html`<option selected>${s.type}</option>`}
          ${types.map((t) => html`<option value=${t.type} ?selected=${t.type === s.type}>${t.label}</option>`)}</select>
        <button class="rm" aria-label="Remove" @click=${() => this.setSteps(k, this.steps[k].filter((_, j) => j !== i))}>${icon("close")}</button>
      </div>
      ${spec?.needs_location && !this.hasLocation ? html`<p class="warn">Needs a location. Set it in Settings.</p>` : nothing}
      ${(spec?.fields ?? []).filter((f) => !HIDDEN.has(f.name)).map((f) => html`<div class="f"><span>${f.label}</span>
        ${fieldInput(f, s, c, (p) => this.patch(k, i, p))}</div>`)}
    </div>`;
  }

  private section(k: Section, title: string, add: string, c: Choices) {
    const types = this.catalog?.[k] ?? [];
    if (!types.length) return nothing;
    return html`<h3>${title}</h3>
      ${this.steps[k].map((s, i) => this.step(k, types, s, i, c))}
      <select class="add" data-add=${k} aria-label=${add} @change=${(e: Event) => {
        const sel = e.target as HTMLSelectElement;
        if (sel.value) this.setSteps(k, [...this.steps[k], defaultConfig(sel.value, types)]);
        sel.value = "";
      }}><option value="" selected>${add}…</option>
        ${types.map((t) => html`<option value=${t.type}>${t.label}</option>`)}</select>`;
  }

  render() {
    const editing = !!this.automation, c = this.choices(), title = editing ? "Edit automation" : "New automation";
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label=${title}
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head">
          <button class="cancel" @click=${this.close}>Cancel</button>
          <h2>${title}</h2>
          <button class="save" data-save ?disabled=${!this.draft() || this.busy} @click=${() => this.save()}>Save</button>
        </div>
        <div class="body">
          <input type="text" name="name" placeholder="Automation name" aria-label="Automation name" autocomplete="off"
            enterkeyhint="done" .value=${this.name} @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
          ${SECTIONS.map((s) => this.section(s.key, s.title, s.add, c))}
          ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}
          <div class="tools">
            <button class="tool" data-test ?disabled=${!this.draft() || this.testing} @click=${() => void this.testNow()}>Test now</button>
            ${editing ? html`<button class="tool" data-duplicate ?disabled=${this.busy} @click=${() => void this.duplicate()}>Duplicate</button>` : nothing}
          </div>
          <p class="note" data-test-note>Runs the real actions.</p>
          ${this.tested.length ? html`<p class="result" data-test-result role="status">${this.tested.join(" ")}</p>` : nothing}
          ${editing ? html`<div class="danger">
            ${this.confirming ? html`<button class="keep" @click=${() => { this.confirming = false; }}>Keep</button>` : nothing}
            <button class="del" ?data-confirm=${this.confirming} data-delete ?disabled=${this.busy}
              @click=${() => this.askDelete()}>${this.confirming ? "Delete automation?" : "Delete automation"}</button>
          </div>` : nothing}
          ${editing && this.open ? html`<re-run-log .api=${this.api} .automationId=${this.automation!.id}></re-run-log>` : nothing}
        </div>
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-automation-editor": AutomationEditor } }
