import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, CatalogService } from "@roomencore/client";
import { startSignIn } from "../service-signin";
import { parts, shared } from "../shared";

type Api = Pick<ApiClient, "services" | "addService" | "connect" | "completeConnect">;

/** Add a Sonos music service: the catalogue (suggested first), filtered by name. A service with a sign-in opens it in a
 *  new tab and then offers "Done, I've logged in". Fires `close` and `changed` (a service was added or signed in). */
@customElement("re-add-service")
export class AddServiceSheet extends LitElement {
  static styles = [shared, parts, css`
    /* One height whatever the list holds. --kb / --vvh follow the visual viewport, so an on-screen keyboard pushes
       the sheet up and shrinks it instead of covering it. */
    .sheet .panel { bottom: var(--kb, 0px); height: min(calc(var(--card-h, 100dvh) * .8), calc(var(--vvh, 100dvh) - var(--sa-t) - 8px)); max-height: none; }
    .panel { display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0;
      padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); flex: none; }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    input { flex: none; box-sizing: border-box; width: 100%; min-height: 44px; margin-top: var(--s3); padding: 0 var(--s3);
      border-radius: 12px; border: 0; background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    ul { flex: 1; min-height: 0; list-style: none; margin: var(--s2) 0 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; }
    li { padding: var(--s1) var(--s2); }
    .line { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 44px; }
    .n { min-width: 0; font-size: 17px; }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
    .act.primary { background: var(--fg); color: var(--bg); }
    .err { margin: 0; font-size: 13px; color: var(--danger); }
    .note { margin: var(--s4) 0; font-size: 15px; }
    @media (min-width: 700px) and (min-height: 560px) { .sheet .panel { bottom: max(var(--kb, 0px), calc(var(--sa-b) + var(--s5))); } }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @state() private list: CatalogService[] | null = null;
  @state() private failed = false;
  @state() private query = "";
  @state() private busy = false;
  @state() private error: { id: number; text: string } | null = null;
  /** The service whose sign-in tab is open. */
  @state() private waiting: number | null = null;

  private fit = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    this.style.setProperty("--kb", `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    this.style.setProperty("--vvh", `${vv.height}px`);
  };

  connectedCallback() {
    super.connectedCallback();
    window.visualViewport?.addEventListener("resize", this.fit);
    window.visualViewport?.addEventListener("scroll", this.fit);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.visualViewport?.removeEventListener("resize", this.fit);
    window.visualViewport?.removeEventListener("scroll", this.fit);
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) this.fit();
    if (changed.has("query")) this.renderRoot.querySelector("ul")?.scrollTo?.(0, 0);
  }

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.error = null; void this.load(); }
  }

  private async load() {
    if (!this.api) return;
    this.failed = false;
    try {
      this.list = await this.api.services();
      // Removed in Music accounts meanwhile: its sign-in is gone too.
      if (!this.list.some((s) => s.id === this.waiting && s.added)) this.waiting = null;
    } catch { this.failed = true; }
  }

  private emit(type: string) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true })); }
  private close = () => this.emit("close");

  private async add(s: CatalogService) {
    const api = this.api!;
    let added = false;
    const addIt = async () => {
      await api.addService(s.id);
      added = true;
      this.list = this.list!.map((x) => (x.id === s.id ? { ...x, added: true } : x));
      this.emit("changed");
    };
    this.busy = true; this.error = null;
    try {
      if (!s.login) await addIt();
      else if (await startSignIn(api, `s${s.id}`, addIt)) this.waiting = s.id;
    } catch {
      this.error = { id: s.id, text: added ? `Added, but couldn't start the sign-in. Try Connect in Music accounts.`
        : `Couldn't add ${s.name}. Try again.` };
    } finally {
      this.busy = false;
    }
  }

  private async done(s: CatalogService) {
    this.busy = true; this.error = null;
    try {
      await this.api!.completeConnect(`s${s.id}`, {});
      this.waiting = null;
      this.emit("changed");
    } catch {
      this.error = { id: s.id, text: "Not linked yet. Finish logging in, then try again." };
    } finally {
      this.busy = false;
    }
  }

  private row(s: CatalogService) {
    const action = this.waiting === s.id
      ? html`<button class="act primary" ?disabled=${this.busy} @click=${() => void this.done(s)}>Done, I've logged in</button>`
      : s.added ? html`<span class="muted">Added</span>`
      : this.canEdit ? html`<button class="act" aria-label="Add ${s.name}" ?disabled=${this.busy} @click=${() => void this.add(s)}>Add</button>`
      : nothing;
    return html`<li><div class="line"><span class="n">${s.name}</span>${action}</div>
      ${this.error?.id === s.id ? html`<p class="err" role="alert">${this.error.text}</p>` : nothing}</li>`;
  }

  render() {
    const q = this.query.trim().toLowerCase();
    const shown = (this.list ?? []).filter((s) => s.name.toLowerCase().includes(q));
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Add a service"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Add a service</h2><button class="close" @click=${this.close}>Close</button></div>
        <p class="note muted">Also add it in the Sonos app. Until then it plays from its stream address: no queueing, and some items won't play.</p>
        <input type="search" placeholder="Search services" aria-label="Search services" autocomplete="off" spellcheck="false"
          .value=${this.query} @input=${(e: Event) => { this.query = (e.target as HTMLInputElement).value; }} />
        ${this.failed ? html`<p class="note muted">Couldn't load the list.</p>
            <button class="act" @click=${() => void this.load()}>Try again</button>`
          : this.list === null ? html`<p class="note muted">Loading…</p>`
          : !shown.length ? html`<p class="note muted">No service by that name.</p>`
          : html`<ul>${shown.map((s) => this.row(s))}</ul>`}
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-add-service": AddServiceSheet } }
