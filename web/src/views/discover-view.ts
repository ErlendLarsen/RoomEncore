import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Group, MediaItem, MusicProvider, Shelf } from "@roomencore/client";
import type { ApiClient } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { shared } from "../shared";
import { splitFavourites } from "../radio";
import "./row-group";
import "./shelf";
import "./station-shelf";

/** Discover: radio stations, each linked service's stations and discover shelves, plus a way to the music services.
 *  Home's sections and Library All's shelves are not repeated here.
 *  Fires `browse-services`; shelves bubble `toast` and `open`. */
@customElement("re-discover")
export class DiscoverView extends LitElement {
  static styles = [shared, css`
    :host { display: block; container-type: inline-size; --section-top: 0; --bleed: 0px; }
    .sections { display: grid; gap: var(--s5); }
    @container (min-width: 700px) { .sections { gap: var(--s6); } }
    .empty { display: grid; gap: var(--s3); justify-items: center; text-align: center; color: var(--fg-2); font-size: 15px; margin: var(--s7) 0 var(--s5); }
    .empty > svg { --icon: 40px; }
    .note { margin: var(--s4) 0; text-align: center; font-size: 15px; color: var(--fg-2); }
    .empty p { margin: 0; }
    .btn { padding: 0 var(--s4); border-radius: 999px; background: var(--glass); }
  `];

  @property({ attribute: false }) api: Pick<ApiClient, "favorites" | "providers" | "library" | "discover"> | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Pick<Actions, "playItem" | "playRef"> | null = null;
  @property({ type: Number }) rev = 0;

  @state() private loading = false;
  @state() private radio: MediaItem[] = [];
  @state() private shelves: Shelf[] = [];
  @state() private failed = false;
  private seq = 0;

  willUpdate(changed: PropertyValues<this>) {
    if (changed.has("api") || changed.has("rev")) void this.load();
  }

  disconnectedCallback() { super.disconnectedCallback(); this.seq++; }

  private async load() {
    const api = this.api;
    const mine = ++this.seq;
    if (!api) { this.loading = false; return; }
    this.loading = true;
    const [fav, provs] = await Promise.allSettled([api.favorites(), api.providers()]);
    const stationProviders: MusicProvider[] = provs.status === "fulfilled"
      ? provs.value.filter((p) => p.status === "connected" && p.library_kinds.includes("stations")) : [];
    const connected = provs.status === "fulfilled" ? provs.value.filter((p) => p.status === "connected") : [];
    const [pages, found] = await Promise.all([
      Promise.allSettled(stationProviders.map((p) => api.library(p.id, "stations"))),
      Promise.allSettled(connected.map((p) => api.discover(p.id)))]);
    if (mine !== this.seq || !this.isConnected) return;
    this.radio = fav.status === "fulfilled" ? splitFavourites(fav.value).stations : [];
    const stations = stationProviders.flatMap((p, i): Shelf[] => {
      const page = pages[i]!;
      return page.status === "fulfilled" && page.value.items.length
        ? [{ title: `${p.name} stations`, provider: p.id, items: page.value.items }] : [];
    });
    // A provider whose discover fails (e.g. needs relinking) just has no shelves; Radio and the rest stay.
    const discovered = found.flatMap((r) => (r.status === "fulfilled" ? r.value.filter((s) => s.items.length) : []));
    this.shelves = [...stations, ...discovered];
    this.failed = fav.status === "rejected" && provs.status === "rejected";
    this.loading = false;
  }

  private browse() {
    this.dispatchEvent(new CustomEvent("browse-services", { bubbles: true, composed: true }));
  }

  private services() {
    return html`<re-row-group><re-row label="Music services" chevron @click=${() => this.browse()}></re-row></re-row-group>`;
  }

  render() {
    if (!this.api) return nothing;
    if (this.loading) return html`<p class="note">Loading…</p>`;
    if (this.failed) {
      return html`<div class="empty"><p>Couldn't load Discover.</p>
        <button class="btn" @click=${() => void this.load()}>Retry</button></div>`;
    }
    const g = this.group?.id ?? null;
    if (!this.radio.length && !this.shelves.length) {
      return html`<div class="empty">${icon("radio")}<p>Nothing to discover yet. Link a music service to see what's on it here.</p>
        <button class="btn" @click=${() => this.browse()}>Music services</button></div>`;
    }
    return html`<div class="sections">
      ${this.radio.length ? html`<re-station-shelf heading="Radio" .items=${this.radio} .groupId=${g} .actions=${this.actions}></re-station-shelf>` : nothing}
      ${this.shelves.map((s) => html`<re-shelf .shelf=${s} .groupId=${g} .actions=${this.actions}></re-shelf>`)}
      ${this.services()}</div>`;
  }
}
