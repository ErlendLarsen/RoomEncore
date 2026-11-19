import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { EnqueueMode, Group, MediaItem, MediaKind, SearchSection } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import type { SearchModel } from "../search-model";
import { shared } from "../shared";
import "./media-row";

const CHIPS: Array<[MediaKind | "all", string]> = [["all", "All"], ["track", "Songs"], ["album", "Albums"], ["playlist", "Playlists"]];
const QUIET: Record<NonNullable<SearchSection["error"]>, (s: string) => string> = {
  relink: (s) => `${s} needs linking.`,
  busy: (s) => `${s} is busy. Try again.`,
  timeout: (s) => `${s} didn't answer. Try again.`,
  unavailable: (s) => `${s} didn't answer. Try again.`,
};

/** The Search tab: a field, kind chips, and one section per service. Fires `toast`, `open`, `more` and `link-service`. */
@customElement("re-search")
export class SearchView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    input { width: 100%; box-sizing: border-box; height: 44px; padding: 0 var(--s4); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none; }
    input::placeholder { color: var(--fg-2); }
    input::-webkit-search-cancel-button { -webkit-appearance: none; }
    .chips { display: flex; gap: var(--s2); margin: var(--s2) 0 0; overflow-x: auto; scrollbar-width: none; }
    .chips button { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; background: var(--track); color: var(--fg-2);
      transition: background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out), transform var(--t-press) var(--ease-out); }
    .chips button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    h2 { margin: var(--s4) 0 var(--s1); font-size: 20px; font-weight: 600; letter-spacing: -.01em; }
    .note { margin: var(--s1) 0 0; font-size: 15px; }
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
    if (!this.group || !this.actions) return this.toast("Choose a room first");
    this.toast(this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode,
      () => this.toast("Couldn't add that. Try again.")));
  }

  private section(s: SearchSection) {
    const err = s.error;
    if (!err && !s.items.length) return nothing;
    return html`<section><h2>${s.service}</h2>
      ${err === "relink"
        ? html`<button class="link" data-link @click=${() => this.dispatchEvent(new CustomEvent("link-service", { detail: { service: s.service }, bubbles: true, composed: true }))}>
            ${icon("link")}Link ${s.service}</button>`
        : err ? html`<p class="note muted">${QUIET[err](s.service)}</p>`
        : s.items.map((it) => html`<re-media-row .item=${it}
            @play=${(e: Event) => this.add(e, "play_now")} @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`)}
    </section>`;
  }

  render() {
    const m = this.model;
    const sections = m?.sections ?? [];
    const empty = !!m && m.query.trim().length >= 2 && !m.loading && !m.failed && sections.every((s) => !s.error && !s.items.length);
    return html`<input type="search" placeholder="Songs, albums, playlists" aria-label="Search music" enterkeyhint="search"
        autocomplete="off" autocapitalize="off" spellcheck="false" .value=${m?.query ?? ""}
        @input=${(e: Event) => m?.setQuery((e.target as HTMLInputElement).value)} />
      <div class="chips" role="group" aria-label="Show">
        ${CHIPS.map(([k, label]) => html`<button aria-pressed=${m?.kind === k ? "true" : "false"} @click=${() => m?.setKind(k)}>${label}</button>`)}
      </div>
      <div aria-busy=${m?.loading ? "true" : "false"}>
        ${m?.failed ? html`<p class="note muted">Search didn't answer. Try again.</p>` : nothing}
        ${empty ? html`<p class="note muted">No results for “${m!.query.trim()}”.</p>` : nothing}
        ${sections.map((s) => this.section(s))}
      </div>`;
  }
}
