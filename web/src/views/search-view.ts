import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { EnqueueMode, Group, MusicItem, SearchGroup } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import type { SearchModel } from "../search-model";
import { shared } from "../shared";
import "./media-row";
import "./more-sentinel";

const CHIPS: Array<[string, string]> = [["all", "All"], ["station", "Radio"], ["shelf", "Shows"], ["track", "Songs"], ["album", "Albums"], ["playlist", "Playlists"]];
/** How many of each section "All" shows per service. */
const PREVIEW = 5;
const items = (g: SearchGroup) => Object.values(g.sections).flat();

/** The Search tab: a field, kind chips, service chips when there's a choice, and one section per music provider. Fires `toast`, `open`, `more` and `link-service`. */
@customElement("re-search")
export class SearchView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    input { width: 100%; box-sizing: border-box; height: 44px; padding: 0 var(--s4); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none; }
    input::placeholder { color: var(--fg-2); }
    input::-webkit-search-cancel-button { -webkit-appearance: none; }
    .chips { display: flex; gap: var(--s2); margin: var(--s2) 0 0; overflow-x: auto; scrollbar-width: none; }
    .chips button { flex: none; white-space: nowrap; padding: 0 var(--s4); border-radius: 999px; font-size: 15px; background: var(--track); color: var(--fg-2);
      transition: background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out), transform var(--t-press) var(--ease-out); }
    .chips button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    h2 { margin: var(--s4) 0 var(--s1); font-size: 20px; font-weight: 600; letter-spacing: -.01em; }
    .note { margin: var(--s3) 0 0; font-size: 15px; }
    .link { width: 100%; justify-content: flex-start; gap: var(--s3); padding: 0 var(--s2); font-size: 17px; font-weight: 500; }
    [aria-busy=true] section { opacity: .6; }
    section { transition: opacity var(--t-state) var(--ease-out); }
    @media (prefers-reduced-motion: reduce) { section { transition: none; } }
  `];

  @property({ attribute: false }) model: SearchModel | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) group: Group | null = null;
  /** Bumped by the owner when the model's data changes. */
  @property({ type: Number }) rev = 0;

  protected firstUpdated() { this.renderRoot.querySelector("input")?.focus(); }

  private toast(text: string) { this.dispatchEvent(new CustomEvent("toast", { detail: text, bubbles: true, composed: true })); }

  private add(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.toast("Choose a speaker first");
    this.toast(this.actions.playRef(this.group.id, (e as CustomEvent<MusicItem>).detail, mode,
      () => this.toast("Couldn't add that. Try again.")));
  }

  private section(g: SearchGroup) {
    const list = this.model?.kind === "all" ? Object.values(g.sections).flatMap((s) => s.slice(0, PREVIEW)) : items(g);
    if (g.status === "ok" && !list.length) return nothing;
    return html`<section><h2>${g.name}</h2>
      ${g.status === "needs_reconnect"
        ? html`<button class="link" data-link @click=${() => this.dispatchEvent(new CustomEvent("link-service", { detail: { service: g.name }, bubbles: true, composed: true }))}>
            ${icon("link")}Link ${g.name}</button>`
        : g.status === "timeout" ? html`<p class="note muted">Timed out. ${g.name} didn't answer in time.</p>`
        : g.status === "error" ? html`<p class="note muted">${g.name} didn't answer. Try again.</p>`
        : html`${list.map((it) => html`<re-media-row .item=${it}
            @play=${(e: Event) => this.add(e, "play_now")} @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`)}
          ${this.more(g)}`}
    </section>`;
  }

  /** "Show more" under a service's list, for one chosen kind that has another page. */
  private more(g: SearchGroup) {
    const m = this.model;
    if (!m || m.kind === "all" || !g.next[m.kind]) return nothing;
    return html`<re-more .busy=${m.paging.has(g.provider)} .failed=${m.moreFailed.has(g.provider)}
      @more=${() => void m.loadMore(g)}></re-more>`;
  }

  /** Which service to search: shown only when there is a choice, i.e. two or more can search. */
  private services() {
    const m = this.model, list = m?.services ?? [];
    if (list.length < 2) return nothing;
    const chip = (id: string, label: string) => html`<button aria-pressed=${(m?.provider ?? "all") === id ? "true" : "false"}
      @click=${() => m?.setProvider(id)}>${label}</button>`;
    return html`<div class="chips" role="group" aria-label="Service">
      ${chip("all", "All services")}${list.map((p) => chip(p.id, p.name))}
    </div>`;
  }

  render() {
    const m = this.model;
    const groups = m?.groups ?? [];
    const empty = !!m && m.query.trim().length >= 2 && !m.loading && !m.failed && groups.every((g) => g.status === "ok" && !items(g).length);
    return html`<input type="search" placeholder="Songs, albums, playlists" aria-label="Search music" enterkeyhint="search"
        autocomplete="off" autocapitalize="off" spellcheck="false" .value=${m?.query ?? ""}
        @input=${(e: Event) => m?.setQuery((e.target as HTMLInputElement).value)} />
      <div class="chips" role="group" aria-label="Show">
        ${CHIPS.map(([k, label]) => html`<button aria-pressed=${m?.kind === k ? "true" : "false"} @click=${() => m?.setKind(k)}>${label}</button>`)}
      </div>
      ${this.services()}
      <div aria-busy=${m?.loading ? "true" : "false"}>
        ${m && !m.failed && !groups.length && m.query.trim().length < 2 ? html`<p class="note muted">Type at least two letters.</p>` : nothing}
        ${m?.failed ? html`<p class="note muted">Search didn't answer. Try again.</p>` : nothing}
        ${m?.loading && !groups.length && m.query.trim().length >= 2 ? html`<p class="note muted">Searching…</p>` : nothing}
        ${empty ? html`<p class="note muted">No results for “${m!.query.trim()}”.</p>` : nothing}
        ${groups.map((g) => this.section(g))}
      </div>`;
  }
}
