import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, EnqueueMode, Group, MediaItem } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { shared } from "../shared";
import "./media-row";

const PAGE = 100;

/** A playlist's tracks, 100 at a time as the end scrolls into view. Fires `back`, `toast`, and `more` (from a track row). */
@customElement("re-playlist")
export class PlaylistView extends LitElement {
  static styles = [shared, css`
    :host { display: block; }
    .back { justify-content: flex-start; gap: var(--s1); padding: 0 var(--s2) 0 0; font-size: 17px; color: var(--fg); --icon: 24px; }
    h2 { margin: var(--s2) 0 var(--s3); font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
    .note { margin: var(--s4) 0 var(--s2); font-size: 15px; text-align: center; }
    .retry { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .fail { text-align: center; }
    .end { height: 1px; }
  `];

  @property({ attribute: false }) api: Pick<ApiClient, "playlistItems"> | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) item!: MediaItem;
  /** Hide the Back button (a card showing one fixed playlist has nowhere to go back to). */
  @property({ type: Boolean }) noBack = false;
  @state() private tracks: MediaItem[] = [];
  @state() private total = 0;
  @state() private failed = false;
  /** False until the first page arrived, so "loading" and "empty" are told apart. */
  @state() private loaded = false;
  private loading = false;
  private loadId = 0;
  private io: IntersectionObserver | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) void this.more(); });
  }

  disconnectedCallback() { super.disconnectedCallback(); this.io?.disconnect(); this.io = null; }

  protected willUpdate(changed: Map<string, unknown>) {
    if (changed.has("item")) { this.loadId++; this.tracks = []; this.total = 0; this.loaded = false; this.loading = false; void this.more(); }
  }

  protected updated() {
    // Re-observing makes the observer report again, so a short page keeps filling the screen.
    const end = this.renderRoot.querySelector(".end");
    if (end) { this.io?.unobserve(end); this.io?.observe(end); }
  }

  private async more() {
    if (this.loading || !this.api || (this.tracks.length && this.tracks.length >= this.total)) return;
    this.loading = true; this.failed = false;
    const id = this.loadId;
    try {
      const r = await this.api.playlistItems(this.item.id, this.tracks.length, PAGE);
      if (id !== this.loadId) return;
      this.tracks = [...this.tracks, ...r.items]; this.total = r.total; this.loaded = true;
      if (!r.items.length) this.total = this.tracks.length; // a short answer must not loop
    } catch {
      if (id === this.loadId) this.failed = true;
    } finally {
      if (id === this.loadId) this.loading = false;
    }
  }

  private toast(text: string) { this.dispatchEvent(new CustomEvent("toast", { detail: text, bubbles: true, composed: true })); }

  private add(e: Event, mode: EnqueueMode) {
    e.stopPropagation();
    if (!this.group || !this.actions) return this.toast("Choose a speaker first");
    this.toast(this.actions.playItem(this.group.id, (e as CustomEvent<MediaItem>).detail, mode, () => this.toast("Couldn't add that. Try again.")));
  }

  render() {
    const more = !this.failed && this.tracks.length < this.total;
    return html`${this.noBack ? nothing : html`<button class="back" aria-label="Back" @click=${() => this.dispatchEvent(new CustomEvent("back"))}>${icon("chevronLeft")}Back</button>`}
      <h2>${this.item.title}</h2>
      ${this.tracks.map((t) => html`<re-media-row .item=${t}
        @play=${(e: Event) => this.add(e, "play_now")} @next=${(e: Event) => this.add(e, "next")} @end=${(e: Event) => this.add(e, "end")}></re-media-row>`)}
      ${this.failed ? html`<div class="fail"><p class="note muted">Couldn't load tracks.</p><button class="retry" @click=${() => void this.more()}>Try again</button></div>` : nothing}
      ${more ? html`<div class="end"></div>` : nothing}
      ${this.failed || this.tracks.length ? nothing : html`<p class="note muted">${this.loaded ? "Nothing here yet." : "Loading…"}</p>`}`;
  }
}
