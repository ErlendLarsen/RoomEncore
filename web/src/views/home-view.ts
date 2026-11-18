import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Group, HouseholdState, Room } from "@roomencore/client";
import type { Actions } from "../actions";
import { icon } from "../icons";
import { progressAt } from "../progress";
import { parts, shared } from "../shared";
import { Ticker } from "../ticker";
import { cover, pct, playButton } from "./bits";

/** The dashboard: what's playing, then every room with its volume, on one screen. */
@customElement("re-home")
export class HomeView extends LitElement {
  static styles = [shared, parts, css`
    :host { display: grid; gap: var(--s3); }
    .now { display: flex; gap: var(--s3); align-items: center; padding: var(--s3); width: 100%; box-sizing: border-box;
      text-align: left; justify-content: flex-start; }
    .now .art { width: 64px; height: 64px; box-shadow: 0 8px 18px -6px rgb(0 0 0 / .5); }
    .t { flex: 1; min-width: 0; }
    .t b { font-weight: 500; font-size: 15px; }
    .t .s { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .chip { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--track); white-space: nowrap; }
    .bar { height: 3px; border-radius: 2px; background: var(--track); margin-top: var(--s2); }
    .bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg); }
    h2 { margin: var(--s2) 0 0; font-size: 13px; font-weight: 500; }
    .rooms { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--s2); }
    .tile { padding: var(--s3) var(--s3) var(--s1); border-radius: var(--r-tile); display: grid; gap: 0; }
    .tile[data-here] { background: rgb(var(--art) / .32); }
    .tile[data-off] { opacity: .5; }
    .name { all: unset; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: var(--s2);
      font-size: 15px; font-weight: 500; min-height: 28px; --icon: 16px; }
    .name:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; border-radius: 6px; }
    .state { font-size: 11px; font-weight: 400; }
    .vol { display: grid; grid-template-columns: 1fr 22px; align-items: center; gap: var(--s2); }
    .vol .n { font-size: 11px; text-align: right; }
    .empty { padding: var(--s5); text-align: center; }
  `];

  @property({ attribute: false }) state: HouseholdState | null = null;
  @property({ attribute: false }) group: Group | null = null;
  @property({ attribute: false }) actions: Actions | null = null;
  constructor() { super(); new Ticker(this); }

  private emit(type: string, detail?: string) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private tile(r: Room) {
    const s = this.state!;
    const g = s.groups[r.group_id];
    const grouped = (g?.member_ids.length ?? 0) > 1;
    const status = !r.available ? "offline" : g?.playback === "playing" ? "" : "idle";
    return html`<div class="tile glass" ?data-here=${r.group_id === this.group?.id} ?data-off=${!r.available}>
      <button class="name" @click=${() => this.emit("select", r.group_id)} aria-label="Show ${r.name}">
        <span>${r.name}</span>
        <span class="state mono muted" style="display:flex;gap:4px;align-items:center">${status}${grouped ? html`<span aria-label="Grouped">${icon("link")}</span>` : nothing}</span>
      </button>
      <div class="vol">
        <input type="range" min="0" max="100" .value=${String(r.volume)} style=${pct(r.volume, 100)}
          aria-label="Volume for ${r.name}" ?disabled=${!r.available}
          @input=${(e: Event) => this.actions?.setRoomVolume(r.id, Number((e.target as HTMLInputElement).value))} />
        <span class="n mono">${r.volume}</span>
      </div>
    </div>`;
  }

  render() {
    const s = this.state;
    if (!s) return html`<p class="empty muted">Loading rooms…</p>`;
    const rooms = Object.values(s.rooms).sort((a, b) => a.name.localeCompare(b.name));
    if (!rooms.length) return html`<p class="empty muted">No speakers found yet. They show up here when the server finds them on the network.</p>`;
    const g = this.group;
    const pos = g ? progressAt(g, Date.now()) ?? 0 : 0;
    const dur = g?.track?.duration_s ?? 0;
    return html`
      ${g ? html`<button class="now glass" @click=${() => this.emit("expand")} aria-label="Open now playing">
        ${cover(g.track)}
        <div class="t">
          <div style="display:flex;gap:var(--s2);align-items:center"><b>${g.track?.title ?? "Nothing playing"}</b>
            <span class="chip">${g.name}</span></div>
          <div class="s muted">${g.track?.artist ?? ""}</div>
          <div class="bar"><i style="width:${dur ? (100 * pos) / dur : 0}%"></i></div>
        </div>
        ${g.track ? playButton(g, () => this.actions?.togglePlay(g.id), 44) : nothing}
      </button>` : nothing}
      <h2>Rooms</h2>
      <div class="rooms">${rooms.map((r) => this.tile(r))}</div>`;
  }
}
