import { html, nothing } from "lit";
import { unsafeSVG } from "lit/directives/unsafe-svg.js";
import type { HostParty, PartyRequest } from "@roomencore/client";
import { qrSvg } from "../qr";

type Active = Extract<HostParty, { active: true }>;
export interface HostActions {
  off: boolean;
  confirming: boolean;
  copied: boolean;
  copy(): void;
  rotate(): void;
  end(): void;
  confirmEnd(yes: boolean): void;
  approve(id: number): void;
  reject(id: number): void;
  remove(id: number): void;
  block(id: number, blocked: boolean): void;
}

const STATUS: Record<PartyRequest["status"], string> = { pending: "Pending", queued: "Queued", rejected: "Declined", removed: "Removed" };
const RECENT = 20;

/** True when a phone on the network can't open the link (it names this machine). */
export const isLocal = (url: string) => {
  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname); } catch { return false; }
};

/** The running party: QR and link, then pending requests, recent ones and guests. */
export function hostView(p: Active, a: HostActions) {
  const name = new Map(p.guests.map((g) => [g.id, g.name]));
  // The server sends newest first; ids grow with time. Pending reads oldest first, recent newest first.
  const byAge = [...p.requests].sort((a, b) => a.id - b.id);
  const pending = byAge.filter((r) => r.status === "pending");
  const recent = byAge.filter((r) => r.status !== "pending").slice(-RECENT).reverse();
  const song = (r: PartyRequest) => html`<div class="meta"><span class="t">${r.title}</span>
    <span class="s">${[r.artist, name.get(r.guest_id)].filter(Boolean).join(" · ")}</span></div>`;
  return html`
    <div class="qr" aria-label="QR code for the party link">${unsafeSVG(qrSvg(p.join_url))}</div>
    <p class="link">${p.join_url}</p>
    <div class="btns">
      <button class="act copy" @click=${a.copy}>${a.copied ? "Copied" : "Copy link"}</button>
      <button class="act rotate" ?disabled=${a.off} @click=${a.rotate}>New link</button>
      ${a.confirming
        ? html`<button class="act primary confirm-end" ?disabled=${a.off} @click=${() => a.confirmEnd(true)}>End party</button>
          <button class="act" @click=${() => a.confirmEnd(false)}>Keep going</button>`
        : html`<button class="act danger end" ?disabled=${a.off} @click=${a.end}>End party</button>`}
    </div>
    ${a.confirming ? html`<p class="hint muted">Guests can't add songs after this. Songs already queued stay.</p>` : nothing}
    <h3>Pending</h3>
    ${pending.length ? html`<ul>${pending.map((r) => html`<li>${song(r)}
      <button class="act primary approve" ?disabled=${a.off} aria-label="Approve ${r.title}" @click=${() => a.approve(r.id)}>Approve</button>
      <button class="act reject" ?disabled=${a.off} aria-label="Reject ${r.title}" @click=${() => a.reject(r.id)}>Reject</button>
      </li>`)}</ul>` : html`<p class="empty muted">${p.approval ? "Nothing waiting." : "Songs go straight to the queue."}</p>`}
    ${recent.length ? html`<h3>Recent</h3><ul>${recent.map((r) => html`<li>${song(r)}
      ${r.status === "queued"
        ? html`<button class="act remove" ?disabled=${a.off} aria-label="Remove ${r.title}" @click=${() => a.remove(r.id)}>Remove</button>`
        : html`<span class="s">${STATUS[r.status]}</span>`}</li>`)}</ul>` : nothing}
    <h3>Guests</h3>
    ${p.guests.length ? html`<ul>${p.guests.map((g) => html`<li><div class="meta"><span class="t">${g.name}</span>
      ${g.blocked ? html`<span class="s">Blocked</span>` : nothing}</div>
      <button class="act ${g.blocked ? "unblock" : "block"}" ?disabled=${a.off} @click=${() => a.block(g.id, !g.blocked)}>
        ${g.blocked ? "Unblock" : "Block"}</button></li>`)}</ul>` : html`<p class="empty muted">No one has joined yet.</p>`}`;
}
