import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, HomeLayout, HomeOption, HomeSection, HomeSectionKind } from "@roomencore/client";
import { parts, shared } from "../shared";

type Api = Pick<ApiClient, "homeLayout" | "setHomeLayout" | "resetHomeLayout">;

const KIND: Record<HomeSectionKind, string> = {
  recent: "Recently played", suggestions: "Suggestions", playlists: "Playlists", favourites: "Favourites",
};
const key = (s: HomeSection) => `${s.kind}/${s.provider}`;
const label = (o: HomeOption) => o.status === "connected" ? o.provider_name : `${o.provider_name} (not connected)`;

/** Settings › Home: which sections show, from which service, in what order. Each change saves at once. */
@customElement("re-home-editor")
export class HomeEditor extends LitElement {
  static styles = [shared, parts, css`
    .row { display: flex; align-items: center; gap: var(--s2); min-height: 44px; }
    .kind { flex: 0 0 8.5em; }
    select { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    .icon { width: 44px; min-height: 44px; border-radius: 12px; background: var(--track); }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
    .hint { margin: var(--s1) 0 0; font-size: 13px; }
    .err { margin: var(--s2) 0 0; font-size: 13px; color: var(--danger); }
  `];

  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @state() private data: HomeLayout | null = null;
  @state() private busy = false;
  @state() private error = "";

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("api") && this.api && !this.data) void this.refresh();
  }

  /** Reload (the settings panel calls this when it opens and on `settings_changed`). */
  async refresh() {
    if (!this.api?.homeLayout) return;
    try { this.data = await this.api.homeLayout(); } catch { /* keep what we have */ }
  }

  private async run(call: () => Promise<HomeLayout>) {
    this.busy = true; this.error = "";
    try { this.data = await call(); }
    catch { this.error = "Couldn't save Home. Try again."; await this.refresh(); }
    finally { this.busy = false; }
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
    return html`<div class="row" data-section=${key(s)}>
      <span class="kind">${KIND[s.kind] ?? s.kind}</span>
      <select aria-label="${KIND[s.kind] ?? s.kind} from" ?disabled=${off}
        @change=${(e: Event) => this.swap(i, (e.target as HTMLSelectElement).value)}>
        ${choices.map((o) => html`<option value=${o.provider} ?selected=${o.provider === s.provider}
          ?disabled=${o.provider !== s.provider && used.has(key(o))}>${label(o)}</option>`)}
      </select>
      <button class="icon" data-up aria-label="Move up" ?disabled=${off || i === 0} @click=${() => this.move(i, -1)}>↑</button>
      <button class="icon" data-down aria-label="Move down" ?disabled=${off || i === sections.length - 1}
        @click=${() => this.move(i, 1)}>↓</button>
      <button class="icon" data-hide aria-label="Hide" ?disabled=${off}
        @click=${() => this.save(sections.filter((_, j) => j !== i))}>✕</button>
    </div>`;
  }

  render() {
    if (!this.data) return html`<p class="muted hint">Loading…</p>`;
    const { sections, options, custom } = this.data;
    const off = !this.canEdit || this.busy;
    const used = new Set(sections.map(key));
    const hidden = options.filter((o) => !used.has(key(o)));
    return html`
      ${sections.length ? sections.map((s, i) => this.row(s, i, off))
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
