import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, Group, HostParty, MusicProvider } from "@roomencore/client";
import { parts, shared, retryFocus } from "../shared";
import { errorText } from "../error-text";
import { partyStyles } from "./party-styles";
import { hostView, isLocal } from "./party-host";

type Api = Pick<ApiClient, "party" | "providers" | "settings" | "startParty" | "endParty" | "rotatePartyCode" | "approveRequest"
  | "rejectRequest" | "removeRequest" | "blockGuest" | "setPublicUrl">;

/** Party mode for the host: start one on a speaker, show the QR code, approve requests and manage guests.
 *  The app calls `refresh()` on `party_changed`. Fires `close`. */
@customElement("re-party-sheet")
export class PartySheet extends LitElement {
  static styles = [shared, parts, partyStyles];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @property({ attribute: false }) groups: Group[] = [];
  /** The speaker picked in the app; the start form defaults to it. */
  @property() selected: string | null = null;
  @state() private party: HostParty | null = null;
  @state() private failed = false;
  @state() private services: MusicProvider[] = [];
  @state() private publicUrl = "";
  @state() private busy = false;
  @state() private error = "";
  @state() private confirming = false;
  @state() private copied = false;

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.error = ""; this.confirming = false; void this.load(); }
  }

  private async load() {
    if (!this.api) return;
    const [ps, st] = await Promise.allSettled([this.api.providers(), this.api.settings()]);
    if (ps.status === "fulfilled") this.services = ps.value.filter((p) => p.status !== "not_connected" && p.capabilities.includes("search")
      && p.service_id === undefined); // party mode refuses added services
    if (st.status === "fulfilled") this.publicUrl = st.value.public_url ?? "";
    await this.refresh();
  }

  async refresh() {
    this.failed = false;
    try { this.party = (await this.api?.party()) ?? this.party; } catch { this.failed = !this.party; }
    if (!this.party?.active) this.confirming = false;
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  private field = <T extends HTMLElement>(name: string) => this.renderRoot.querySelector(`[name=${name}]`) as T;

  /** Run one host action, then reload the party; a failure shows the server's detail. */
  private async run(fn: () => Promise<unknown>) {
    if (this.busy) return;
    this.busy = true; this.error = "";
    try { await fn(); await this.refresh(); }
    catch (e) { this.error = errorText(e, "Something went wrong. Try again."); }
    finally { this.busy = false; }
  }

  private start() {
    const total = this.field<HTMLInputElement>("max_total").value.trim();
    void this.run(() => this.api!.startParty({
      group_id: this.field<HTMLSelectElement>("speaker").value,
      service: this.field<HTMLSelectElement>("service").value,
      approval: this.field<HTMLInputElement>("approval").checked,
      max_waiting: Number(this.field<HTMLInputElement>("max_waiting").value) || 3,
      max_total: total ? Number(total) : null,
    }));
  }

  private savePublic(e: Event) {
    e.preventDefault();
    const url = this.field<HTMLInputElement>("public_url").value.trim();
    void this.run(async () => { this.publicUrl = (await this.api!.setPublicUrl(url || null)).public_url ?? ""; });
  }

  private async copy(url: string) {
    try { await navigator.clipboard.writeText(url); this.copied = true; setTimeout(() => { this.copied = false; }, 2000); }
    catch { this.error = "Couldn't copy. Select the link and copy it."; }
  }

  private startForm() {
    const off = !this.canEdit || this.busy;
    const speaker = this.groups.some((g) => g.id === this.selected) ? this.selected : this.groups[0]?.id;
    return html`
      <p class="hint muted">Guests scan a code and add songs to one speaker. They don't need the app or an account.</p>
      <div class="fgroup">
      <div class="row"><span>Speaker</span><select name="speaker" aria-label="Speaker" ?disabled=${off}>
        ${this.groups.map((g) => html`<option value=${g.id} ?selected=${g.id === speaker}>${g.name}</option>`)}</select></div>
      <div class="row"><span>Search in</span><select name="service" aria-label="Service guests search" ?disabled=${off}>
        ${this.services.map((s) => html`<option value=${s.id}>${s.name}</option>`)}</select></div>
      </div>
      ${this.services.length ? nothing : html`<p class="hint muted">Connect a music service that can search first.</p>`}
      <div class="fgroup">
      <label class="row"><span>Approve each song</span><input class="switch" type="checkbox" name="approval" checked ?disabled=${off} /></label>
      <label class="row"><span>Songs waiting per guest</span>
        <input type="number" name="max_waiting" min="1" max="20" value="3" inputmode="numeric" ?disabled=${off} /></label>
      <label class="row"><span>Songs per guest in all</span>
        <input type="number" name="max_total" min="1" max="200" placeholder="No limit" inputmode="numeric" ?disabled=${off} /></label>
      </div>
      <button class="act primary start" ?disabled=${off || !this.services.length || !speaker} @click=${this.start}>Start party</button>`;
  }

  private publicForm(joinUrl: string | null) {
    const off = !this.canEdit || this.busy;
    return html`<h3>Public address</h3>
      ${joinUrl && isLocal(joinUrl) ? html`<p class="err">Guests' phones can't open localhost. Set the address they can reach,
        or open RoomEncore from its network address.</p>` : nothing}
      <form class="public row" @submit=${this.savePublic}>
        <input name="public_url" type="url" inputmode="url" placeholder="http://192.168.1.5:8584" aria-label="Public address"
          .value=${this.publicUrl} ?disabled=${off} />
        <button class="act" ?disabled=${off}>Save</button></form>
      <p class="hint muted">Optional. The join link starts with this address. Leave empty to use the server's own.</p>`;
  }

  render() {
    const p = this.party;
    const off = !this.canEdit || this.busy;
    const live = p?.active ? hostView(p, {
      off, confirming: this.confirming, copied: this.copied,
      copy: () => void this.copy(p.join_url),
      rotate: () => void this.run(() => this.api!.rotatePartyCode()),
      end: () => { this.confirming = true; },
      confirmEnd: (yes) => { this.confirming = false; if (yes) void this.run(() => this.api!.endParty()); },
      approve: (id) => void this.run(() => this.api!.approveRequest(id)),
      reject: (id) => void this.run(() => this.api!.rejectRequest(id)),
      remove: (id) => void this.run(() => this.api!.removeRequest(id)),
      block: (id, b) => void this.run(() => this.api!.blockGuest(id, b)),
    }) : null;
    const speaker = p?.active ? this.groups.find((g) => g.id === p.group_id)?.name : null;
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Party"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>${speaker ? `Party in ${speaker}` : "Party"}</h2><button class="close" @click=${this.close}>Close</button></div>
        <div class="scroll">
        ${this.failed ? html`<p class="hint muted" role="alert">Couldn't load the party.</p>
            <div class="btns"><button class="act" data-retry @click=${(e: Event) => { retryFocus(e); void this.load(); }}>Try again</button></div>`
          : p === null ? html`<p class="hint muted">Loading…</p>` : live ?? this.startForm()}
        <p class="err" role="alert">${this.error}</p>
        ${p ? this.publicForm(p.active ? p.join_url : null) : nothing}
        </div>
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-party-sheet": PartySheet } }
