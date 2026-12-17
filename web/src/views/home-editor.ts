import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, HomeLayout, HomeOption, HomeSection, HomeSectionKind, MusicItem } from "@roomencore/client";
import { pinList, type Pins } from "../pins";
import { icon } from "../icons";
import { parts, shared } from "../shared";

type Api = Pick<ApiClient, "homeLayout" | "setHomeLayout" | "resetHomeLayout" | "pins" | "setPins">;

const KIND: Record<HomeSectionKind, string> = {
  recent: "Recently played", suggestions: "Suggestions", playlists: "Playlists", favourites: "Favourites", pins: "Pinned",
};
const key = (s: HomeSection) => `${s.kind}/${s.provider}`;
const label = (o: HomeOption) => o.status === "connected" ? o.provider_name : `${o.provider_name} (not connected)`;

/** Settings › Home: which sections show, from which service, in what order. Each change saves at once. */
@customElement("re-home-editor")
export class HomeEditor extends LitElement {
  static styles = [shared, parts, css`
    /* One row per section: what it is, with its source picker under it, and its controls at the end. */
    .row { display: flex; align-items: center; gap: var(--s1); min-height: 52px; padding: var(--s2) 0; }
    .row:not(:first-child) { border-top: .5px solid var(--track); }
    .src { flex: 1; min-width: 0; display: grid; gap: var(--s1); margin-right: var(--s1); }
    .src select { width: 100%; text-overflow: ellipsis; padding-right: var(--s5); }
    .kind { font-size: 13px; color: var(--fg-2); }
    .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    select { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    .mv { width: 44px; min-height: 44px; border-radius: 12px; background: none; color: var(--fg-2); --icon: 18px; }
    .mv:not(:disabled):active { background: var(--track); }
    .mv:disabled { opacity: .3; }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
    .pin { padding-left: var(--s4); }
    .pin span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 15px; }
    .hint { margin: var(--s1) 0 0; font-size: 13px; }
    .err { margin: var(--s2) 0 0; font-size: 13px; color: var(--danger); }
  `];

  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @state() private data: HomeLayout | null = null;
  @state() private pins: Pins = {};
  @state() private busy = false;
  @state() private error = "";

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("api") && this.api && !this.data) void this.refresh();
  }

  /** Reload (the settings panel calls this when it opens and on `settings_changed`). */
  async refresh() {
    if (!this.api?.homeLayout) return;
    try { this.data = await this.api.homeLayout(); } catch { /* keep what we have */ }
    try { this.pins = (await this.api.pins()).lists; } catch { /* keep what we have */ }
  }

  private async run(call: () => Promise<HomeLayout>) {
    this.busy = true; this.error = "";
    try { this.data = await call(); }
    catch { this.error = "Couldn't save Home. Try again."; await this.refresh(); }
    finally { this.busy = false; }
  }

  private async savePins(list: string, items: MusicItem[]) {
    this.busy = true; this.error = "";
    try { this.pins = (await this.api!.setPins(list, items)).lists; }
    catch { this.error = "Couldn't save Home. Try again."; await this.refresh(); }
    finally { this.busy = false; }
  }

  /** The items of a pins section, each with move up, move down and remove. */
  private pinRows(s: HomeSection, off: boolean) {
    const list = pinList(s.provider), items = this.pins[list] ?? [];
    const move = (i: number, by: number) => {
      const next = [...items];
      [next[i], next[i + by]] = [next[i + by]!, next[i]!];
      void this.savePins(list, next);
    };
    return items.map((it, i) => html`<div class="row pin" data-pin=${it.ref}>
      <span>${it.title}</span>
      <button class="mv" data-pin-up aria-label="Move ${it.title} up" ?disabled=${off || i === 0} @click=${() => move(i, -1)}>${icon("arrowUp")}</button>
      <button class="mv" data-pin-down aria-label="Move ${it.title} down" ?disabled=${off || i === items.length - 1}
        @click=${() => move(i, 1)}>${icon("arrowDown")}</button>
      <button class="mv" data-pin-remove aria-label="Remove ${it.title}" ?disabled=${off}
        @click=${() => void this.savePins(list, items.filter((_, j) => j !== i))}>${icon("close")}</button>
    </div>`);
  }

  private save(sections: HomeSection[]) { void this.run(() => this.api!.setHomeLayout(sections)); }

  private move(i: number, by: number) {
    const s = [...this.data!.sections];
    [s[i], s[i + by]] = [s[i + by]!, s[i]!];
    this.save(s);
  }

  private swap(i: number, provider: string) {
    const s = [...this.data!.sections];
    s[i] = { kind: s[i]!.kind, provider };
    this.save(s);
  }

  private add(value: string) {
    const o = this.data!.options.find((x) => key(x) === value);
    if (o) this.save([...this.data!.sections, { kind: o.kind, provider: o.provider }]);
  }

  private row(s: HomeSection, i: number, off: boolean) {
    const { sections, options } = this.data!;
    const used = new Set(sections.map(key));
    const mine = options.filter((o) => o.kind === s.kind);
    const choices = mine.some((o) => o.provider === s.provider) ? mine
      : [...mine, { ...s, provider_name: s.provider, status: "unavailable" }];
    // A pinned list is its own source, so its row is named after it and has no picker.
    const source = s.kind === "pins"
      ? html`<span class="name">${label(choices.find((o) => o.provider === s.provider)!)}</span>`
      : html`<div class="src"><span class="kind">${KIND[s.kind] ?? s.kind}</span>
        <select aria-label="${KIND[s.kind] ?? s.kind} from" ?disabled=${off}
          @change=${(e: Event) => this.swap(i, (e.target as HTMLSelectElement).value)}>
          ${choices.map((o) => html`<option value=${o.provider} ?selected=${o.provider === s.provider}
            ?disabled=${o.provider !== s.provider && used.has(key(o))}>${label(o)}</option>`)}
        </select></div>`;
    return html`<div class="row" data-section=${key(s)}>
      ${source}
      <button class="mv" data-up aria-label="Move up" ?disabled=${off || i === 0} @click=${() => this.move(i, -1)}>${icon("arrowUp")}</button>
      <button class="mv" data-down aria-label="Move down" ?disabled=${off || i === sections.length - 1}
        @click=${() => this.move(i, 1)}>${icon("arrowDown")}</button>
      <button class="mv" data-hide aria-label="Hide" ?disabled=${off}
        @click=${() => this.save(sections.filter((_, j) => j !== i))}>${icon("close")}</button>
    </div>`;
  }

  render() {
    if (!this.data) return html`<p class="muted hint">Loading…</p>`;
    const { sections, options, custom } = this.data;
    const off = !this.canEdit || this.busy;
    const used = new Set(sections.map(key));
    const hidden = options.filter((o) => !used.has(key(o)));
    return html`
      ${sections.length ? sections.map((s, i) => html`${this.row(s, i, off)}${s.kind === "pins" ? this.pinRows(s, off) : nothing}`)
        : html`<p class="muted hint">Home is empty. Add a section below.</p>`}
      ${hidden.length ? html`<div class="row"><select name="add" aria-label="Add a section" ?disabled=${off}
          @change=${(e: Event) => { const t = e.target as HTMLSelectElement; this.add(t.value); t.value = ""; }}>
          <option value="" selected>Add a section…</option>
          ${hidden.map((o) => html`<option value=${key(o)}>${KIND[o.kind] ?? o.kind} · ${label(o)}</option>`)}
        </select></div>` : nothing}
      ${custom ? html`<div class="row"><button class="act" data-reset ?disabled=${off}
          @click=${() => void this.run(() => this.api!.resetHomeLayout())}>Reset to default</button></div>` : nothing}
      ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-home-editor": HomeEditor } }
