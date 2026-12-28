import { html, type TemplateResult } from "lit";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import type { HostParty, PartyRequest } from "@roomencore/client";
import { qrSvg } from "../qr";
import type { CardSession } from "./card-session";
import { registerCard, RoomEncoreCardBase, type CardConfig } from "./base-card";

const POLL_MS = 5000;
const STYLE = html`<style>
  .party { padding: 16px; color: var(--primary-text-color, var(--fg)); background: var(--ha-card-background, transparent);
    border-radius: var(--ha-card-border-radius, 12px); }
  h2 { margin: 0 0 8px; font-size: 18px; font-weight: 600; }
  .muted, .speaker, .link { color: var(--secondary-text-color, var(--fg-2)); font-size: 14px; }
  .qr { color: #000; background: #fff; border-radius: 12px; padding: 8px; width: min(100%, 240px); margin: 12px auto;
    box-sizing: border-box; }
  .qr svg { display: block; width: 100%; height: auto; }
  .link { text-align: center; overflow-wrap: anywhere; user-select: all; }
  .pending { list-style: none; margin: 12px 0 0; padding: 0; }
  .pending li { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--divider-color, var(--track)); }
  .pending .what { flex: 1; min-width: 0; }
  .pending .t, .pending .a { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pending .a { color: var(--secondary-text-color, var(--fg-2)); font-size: 13px; }
  button { font: inherit; font-size: 14px; border: 0; border-radius: 999px; min-height: 44px; min-width: 44px; padding: 0 var(--s4); cursor: pointer;
    background: var(--primary-color, var(--fg)); color: var(--text-primary-color, var(--bg)); }
  button.reject { background: transparent; color: var(--primary-text-color, var(--fg)); border: 1px solid var(--divider-color, var(--track)); }
  button:disabled { opacity: .5; cursor: default; }
  .error { color: var(--error-color, var(--danger)); font-size: 14px; margin-top: 8px; }
  .party .note { padding: 0 0 12px; }
</style>`;

/** The error text to show: HA's policy refusal is not an ApiError, so read `message` from whatever came back. */
function errorText(e: unknown, what: string): string {
  const code = (e as { code?: unknown })?.code;
  if (code === "forbidden") return `Only Home Assistant admins can ${what}.`;
  return (e as { message?: string })?.message ?? String(e);
}

/** `custom:roomencore-party`: the running party's QR code and link, with pending requests to approve or reject;
 *  with no party, a button that starts one in the shown speaker with the first service that can search. */
export class RoomEncorePartyCard extends RoomEncoreCardBase {
  private party: HostParty | null = null;
  private error = "";      // the last action's failure
  private loadError = "";  // the last load's failure; cleared by the next good load
  private busy = false;
  private boundTo: CardSession | null = null;
  private unbind: Array<() => void> = [];
  private seq = 0;

  static getStubConfig(): CardConfig { return {}; }

  getCardSize() { return 6; }

  setConfig(config: CardConfig) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.title !== undefined && typeof config.title !== "string") throw new Error("title must be a string");
    super.setConfig({ type: config.type, title: config.title, entry_id: config.entry_id, show_selector: config.show_selector, pill: config.pill }); // no entity or speaker: the pill or what's playing
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.release();
  }

  private release() {
    this.unbind.forEach((f) => f());
    this.unbind = [];
    this.boundTo = null;
  }

  /** Follow the session the base card holds: reload on `party_changed`, and poll while connected. */
  private bind(session: CardSession) {
    if (this.boundTo === session) return;
    this.release();
    this.boundTo = session;
    const timer = setInterval(() => { if (session.store.status === "open") void this.load(); }, POLL_MS);
    this.unbind = [
      session.store.subscribe((e) => { if (e.type === "party_changed") void this.load(); }),
      () => clearInterval(timer),
    ];
    void this.load();
  }

  private async load() {
    const session = this.boundTo;
    if (!session) return;
    const n = ++this.seq;
    try {
      const p = await session.api.party();
      if (n !== this.seq || session !== this.boundTo) return;
      this.party = p;
      this.loadError = "";
    } catch (e) {
      if (n !== this.seq || session !== this.boundTo) return;
      this.loadError = errorText(e, "see the party");
    }
    this.paint();
  }

  private async act(what: string, run: (s: CardSession) => Promise<unknown>) {
    const session = this.boundTo;
    if (!session || this.busy) return;
    this.busy = true;
    this.error = "";
    this.paint();
    try { await run(session); } catch (e) { this.error = errorText(e, what); }
    this.busy = false;
    await this.load();
  }

  private startParty() {
    return this.act("start a party", async (s) => {
      const group_id = this.group?.id;
      if (!group_id) throw new Error("No speaker to start a party in.");
      const providers = await s.api.providers();
      const service = providers.find((p) => p.status !== "not_connected" && p.capabilities.includes("search")
        && p.service_id === undefined)?.id; // party mode refuses added services
      if (!service) throw new Error("Connect a music service that can search first.");
      await s.api.startParty({ group_id, service });
    });
  }

  private row(r: PartyRequest) {
    return html`<li>
      <span class="what"><span class="t">${r.title}</span>${r.artist ? html`<span class="a">${r.artist}</span>` : null}</span>
      <button class="approve" ?disabled=${this.busy} @click=${() => this.act("approve songs", (s) => s.api.approveRequest(r.id))}>Approve</button>
      <button class="reject" ?disabled=${this.busy} @click=${() => this.act("reject songs", (s) => s.api.rejectRequest(r.id))}>Reject</button>
    </li>`;
  }

  protected renderBody(): TemplateResult {
    if (this.session) this.bind(this.session);
    const title = typeof this.config.title === "string" ? this.config.title : "Party";
    const p = this.party;
    const shown = this.error || this.loadError;
    const error = shown ? html`<div class="error" role="alert">${shown}</div>` : null;
    let body: TemplateResult;
    if (!p) body = html`<div class="note">Loading…</div>`;
    else if (!p.active && this.hass?.user?.is_admin !== true) {
      body = html`<div class="note">No party running. A Home Assistant admin can start one.</div>`;
    } else if (!p.active) {
      body = html`<div class="note">No party running. Start one and guests can add songs from their phones.</div>
        <button class="start" ?disabled=${this.busy} @click=${() => this.startParty()}>Start party</button>`;
    } else {
      const speaker = this.state?.groups[p.group_id]?.name ?? "A speaker that is gone";
      const pending = p.requests.filter((r) => r.status === "pending").sort((a, b) => a.id - b.id);
      body = html`<div class="speaker">Playing in ${speaker}</div>
        <div class="qr" aria-label="QR code for the party link">${unsafeSVG(qrSvg(p.join_url))}</div>
        <div class="link">${p.join_url}</div>
        ${pending.length
          ? html`<ul class="pending">${pending.map((r) => this.row(r))}</ul>`
          : html`<div class="muted">${p.approval ? "No songs waiting." : "Songs go straight to the queue."}</div>`}`;
    }
    return html`${STYLE}<div class="party"><h2>${title}</h2>${body}${error}</div>`;
  }
}

registerCard("roomencore-party", RoomEncorePartyCard, "RoomEncore party",
  "The party's QR code and join link, with song requests to approve.");
