import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ApiError, type ApiClient, type MusicService } from "@roomencore/client";
import { parts, shared, retryFocus } from "../shared";

const PENDING = "roomencore.linking";
/** A started link is remembered as "name|time" for 15 minutes; older ones are dropped, so a service linked another way never shows a stale Done. */
const PENDING_MS = 15 * 60_000;
const pending = () => {
  try {
    const [name, at] = (localStorage.getItem(PENDING) ?? "").split("|");
    if (name && Date.now() - Number(at) < PENDING_MS) return name;
    localStorage.removeItem(PENDING);
  } catch { /* storage off */ }
  return null;
};

/** Music services and linking. Link opens the service's login in a new tab; once the person has logged in, Done checks it.
 *  Never polls: each check is one tap. Fires `close` and `linked`. */
@customElement("re-services")
export class ServicesSheet extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    ul { list-style: none; margin: var(--s2) 0 0; padding: 0; }
    li { padding: var(--s2) var(--s2); min-height: 48px; display: grid; gap: var(--s1); }
    .line { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 44px; }
    .n { font-size: 17px; }
    .s { font-size: 15px; }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); }
    .act.primary { background: var(--fg); color: var(--bg); }
    .err { margin: 0; font-size: 13px; color: var(--danger); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  /** False (non-admin Home Assistant users): shows link state only, no Link or Done. */
  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Pick<ApiClient, "musicServices" | "beginLink" | "completeLink"> | null = null;
  @state() private services: MusicService[] | null = null;
  @state() private failed = false;
  @state() private waiting: string | null = null;
  @state() private busy = false;
  @state() private error: { name: string; text: string } | null = null;

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.waiting = pending(); this.error = null; void this.refresh(); }
  }

  private async refresh() {
    this.failed = false;
    try { this.services = (await this.api?.musicServices()) ?? this.services; } catch { this.failed = !this.services; }
    if (this.services?.some((s) => s.name === this.waiting && s.linked)) this.setWaiting(null);
  }

  /** Remembered across reloads: the login can replace this page, or iOS can reload the app, before Done. */
  private setWaiting(name: string | null) {
    this.waiting = name;
    try { if (name) localStorage.setItem(PENDING, `${name}|${Date.now()}`); else localStorage.removeItem(PENDING); } catch { /* storage off */ }
  }

  private close = () => this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));

  private async link(name: string) {
    // Open the tab inside the tap: iOS Safari blocks a window.open that follows an await.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    this.busy = true; this.error = null;
    try {
      const url = await this.api!.beginLink(name);
      this.setWaiting(name);
      if (tab) tab.location.href = url; else window.open(url, "_blank");
    } catch {
      tab?.close();
      this.error = { name, text: "Couldn't start linking. Try again." };
    } finally {
      this.busy = false;
    }
  }

  private async done(name: string) {
    this.busy = true; this.error = null;
    try {
      await this.api!.completeLink(name);
      this.setWaiting(null);
      await this.refresh();
      this.dispatchEvent(new CustomEvent("linked", { bubbles: true, composed: true }));
    } catch (e) {
      this.error = { name, text: e instanceof ApiError && e.code === "invalid_request"
        ? "Not linked yet. Finish logging in, then try again." : "Couldn't check. Try again." };
    } finally {
      this.busy = false;
    }
  }

  private row(s: MusicService) {
    const err = this.error?.name === s.name ? this.error.text : null;
    const action = s.linked || s.kind !== "smapi" ? html`<span class="s muted">${s.kind !== "smapi" ? "Built in" : "Linked"}</span>`
      : !this.canEdit ? html`<span class="s muted">Not linked</span>`
      : this.waiting === s.name
        ? html`<button class="act primary" ?disabled=${this.busy} @click=${() => void this.done(s.name)}>Done – I've logged in</button>`
        : html`<button class="act" ?disabled=${this.busy} aria-label="Link ${s.name}" @click=${() => void this.link(s.name)}>Link</button>`;
    return html`<li><div class="line"><span class="n">${s.name}</span>${action}</div>
      ${err ? html`<p class="err" role="alert">${err}</p>` : nothing}</li>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Music services"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Music services</h2><button class="close" @click=${this.close}>Close</button></div>
        <div class="scroll">${this.failed ? html`<p class="muted" role="alert">Couldn't load the services.</p>
            <button class="act" data-retry @click=${(e: Event) => { retryFocus(e); void this.refresh(); }}>Try again</button>`
          : !this.services ? html`<p class="muted">Loading…</p>`
          : !this.services.length ? html`<p class="muted">No music services found on your speakers.</p>`
          : html`<ul>${this.services.map((s) => this.row(s))}</ul>`}</div>
      </div>
    </div>`;
  }
}
