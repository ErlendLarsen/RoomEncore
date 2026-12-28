import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, ConnectStep, MusicProvider } from "@roomencore/client";
import { icon } from "../icons";
import { startSignIn } from "../service-signin";
import { parts, shared, retryFocus } from "../shared";
import { PASTE_URI, RELAY_ENABLED, RELAY_URI } from "../spotify-setup";

type Api = Pick<ApiClient, "providers" | "connect" | "completeConnect" | "disconnect" | "removeService">;
type Wait = "sonos" | "paste" | "relay" | null;

const SONOS_LINE = "Log in once for search, playing, Discover Weekly and your mixes, and artist pages.";
const SONOS_EXTRA = "Log in once more, through Sonos, for Discover Weekly and your mixes, artist pages and song radio.";
const OWN_LINE = "Optional, on top: open and edit your playlists, save songs and see recently played. Needs your own Spotify app; setup takes a few minutes, once.";
const POLL_MS = 3000, POLL_TRIES = 300; // the server keeps a started link for 15 minutes
const DASHBOARD = "https://developer.spotify.com/dashboard";
const GUIDE = "https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/spotify-developer-app.md";

const STATUS: Record<MusicProvider["status"], string> = {
  connected: "Connected", needs_reconnect: "Needs reconnecting", not_connected: "Not connected",
};

/** Music accounts: status per provider, and Connect / Reconnect / Disconnect for admins.
 *  The Apple token is read from a password field, sent once and cleared; it is never kept or stored.
 *  Added services get Remove, and their link sign-in. Fires `close`, `changed` (an account was connected, disconnected or
 *  removed), `add-service` (open the catalogue) and `services` (open the Sonos services sheet). */
@customElement("re-accounts")
export class AccountsView extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .banner { margin: var(--s3) 0 0; padding: var(--s2) var(--s3); border-radius: var(--r-tile); background: var(--track); font-size: 15px; }
    ul { list-style: none; margin: var(--s2) 0 0; padding: 0; }
    li { padding: var(--s2); display: grid; gap: var(--s2); }
    .line { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 44px; }
    .n { font-size: 17px; }
    .s { font-size: 15px; }
    .form { display: flex; flex-wrap: wrap; gap: var(--s2); }
    input { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    a { color: var(--fg); }
    a.guide { display: flex; align-items: center; min-height: 44px; }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
    .act.primary { background: var(--fg); color: var(--bg); }
    .err { margin: 0; font-size: 13px; color: var(--danger); }
    .hint { margin: 0; font-size: 13px; }
    ol { margin: var(--s2) 0; padding-left: var(--s4); font-size: 15px; display: grid; gap: var(--s2); }
    code { font-size: 13px; word-break: break-all; }
    .addr { display: flex; align-items: center; gap: var(--s2); }
    .addr code { flex: 1; min-width: 0; }
    .link { min-height: 44px; font-size: 15px; color: var(--fg-2); text-decoration: underline; text-align: left; }
    .links { margin-top: var(--s4); border-radius: var(--r-panel); background: color-mix(in srgb, var(--fg) 7%, transparent); overflow: hidden; }
    .more { width: 100%; min-height: 52px; padding: 0 var(--s3); justify-content: space-between; font-size: 15px; color: var(--fg); }
    .more:not(:first-child) { border-top: .5px solid var(--track); }
    .more span { display: flex; color: var(--fg-2); --icon: 18px; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  /** False (non-admin Home Assistant users): status only. */
  @property({ type: Boolean }) canEdit = true;
  @property({ attribute: false }) api: Api | null = null;
  @state() private list: MusicProvider[] | null = null;
  @state() private failed = false;
  @state() private busy = false;
  @state() private error: { id: string; text: string } | null = null;
  @state() private wait: Wait = null;
  @state() private copied: string | null = null;
  @state() private devOpen = false;
  /** The added service whose sign-in tab is open. */
  @state() private linking: string | null = null;
  private lastId = "";
  private poll: ReturnType<typeof setInterval> | null = null;
  private tries = 0;
  private asking = false;

  disconnectedCallback() { super.disconnectedCallback(); this.stopPoll(); }

  /** A Sonos login finishes by itself: ask while the sheet is open and waiting for it. */
  protected updated() {
    if (!this.open || this.wait !== "sonos") return this.stopPoll();
    if (this.poll === null) { this.tries = 0; this.poll = setInterval(() => void this.ask(), POLL_MS); }
  }

  private stopPoll() {
    if (this.poll !== null) clearInterval(this.poll);
    this.poll = null;
  }

  private async ask() {
    if (++this.tries > POLL_TRIES) {
      this.wait = null;
      this.error = { id: "spotify", text: "Not linked. Try again." };
      return;
    }
    if (this.asking) return;
    this.asking = true;
    try {
      await this.api!.completeConnect("spotify", {});
      if (this.wait === "sonos") { this.stopPoll(); await this.finished(); }
    } catch { /* not logged in yet */ } finally { this.asking = false; }
  }

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.error = null; void this.refresh(); }
  }

  private async refresh() {
    this.failed = false;
    try { this.list = (await this.api?.providers()) ?? this.list; } catch { this.failed = !this.list; }
  }

  private emit(type: string) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true })); }
  private close = () => this.emit("close");
  private field(name: string) { return this.renderRoot.querySelector<HTMLInputElement>(`input[name=${name}]`); }

  private async run(id: string, failText: string, fn: () => Promise<unknown>) {
    this.busy = true; this.error = null;
    try { await fn(); } catch { this.error = { id, text: failText }; } finally { this.busy = false; }
  }

  private async finished() {
    this.wait = null;
    await this.refresh();
    this.emit("changed");
  }

  private connectApple() {
    const f = this.field("apple-token");
    const token = f?.value.trim() ?? "";
    if (f) f.value = ""; // cleared before the request: the token lives only in this call
    if (!token) return;
    void this.run("apple", "Couldn't connect Apple Music. Check the token and try again.", async () => {
      await this.api!.connect("apple", { user_token: token });
      await this.finished();
    });
  }

  /** Opens the tab inside the tap (iOS Safari blocks a window.open after an await), then points it at the login. */
  private spotifyStart(body: Record<string, unknown>, mode?: string) {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    void this.run("spotify", "Couldn't start linking. Try again.", async () => {
      let step: ConnectStep;
      try { step = await this.api!.connect("spotify", body); } catch (e) { tab?.close(); throw e; }
      if (step.step === "done") { tab?.close(); return this.finished(); }
      if (step.url) { if (tab) tab.location.href = step.url; else window.open(step.url, "_blank"); }
      else tab?.close();
      this.wait = step.step !== "paste_url" ? "sonos" : mode === "relay" ? "relay" : "paste";
    });
  }

  /** Relay only on the app's own root page (its callback route lives there); paste otherwise. */
  private spotifyDev(forcePaste = false) {
    const id = this.field("client-id")?.value.trim() || this.lastId;
    if (!id) return;
    this.lastId = id;
    const mode = RELAY_ENABLED && !forcePaste && location.pathname === "/" ? "relay" : "paste";
    this.spotifyStart({ client_id: id, mode, origin: location.origin }, mode);
  }

  private async copy(text: string) {
    try { await navigator.clipboard.writeText(text); this.copied = text; } catch { return; }
    setTimeout(() => { if (this.copied === text) this.copied = null; }, 2000);
  }

  private address(uri: string) {
    return html`<div class="addr"><code>${uri}</code><button class="act" aria-label="Copy ${uri}"
      @click=${() => void this.copy(uri)}>${this.copied === uri ? "Copied" : "Copy"}</button></div>`;
  }

  private devApp() {
    return html`<div class="form"><button class="act" aria-expanded=${this.devOpen}
        @click=${() => { this.devOpen = !this.devOpen; }}>Add playlist editing and saving</button></div>
      <p class="muted hint">${OWN_LINE} <a class="guide" href=${GUIDE} target="_blank" rel="noopener noreferrer">Step-by-step guide</a></p>
      ${this.devOpen ? html`<ol><li>Create an app at <a href=${DASHBOARD} target="_blank" rel="noopener noreferrer"><code>developer.spotify.com/dashboard</code></a>.</li>
          <li>Add ${RELAY_ENABLED ? "these redirect addresses" : "this redirect address"} in its settings:
            ${RELAY_ENABLED ? this.address(RELAY_URI) : nothing}${this.address(PASTE_URI)}</li>
          <li>Paste its Client ID here.</li></ol>
        <div class="form"><input name="client-id" autocomplete="off" spellcheck="false" placeholder="Client ID" aria-label="Spotify client ID">
          <button class="act primary" ?disabled=${this.busy} @click=${() => this.spotifyDev()}>Continue</button></div>
        ${RELAY_ENABLED ? html`<button class="link" @click=${() => this.spotifyDev(true)}>Trouble signing in? Use paste instead</button>` : nothing}` : nothing}`;
  }

  private spotifyFinish(body: Record<string, unknown>) {
    void this.run("spotify", this.wait === "paste" ? "That link didn't work. Copy the whole address and try again."
      : "Not linked yet. Finish logging in, then try again.", async () => {
      await this.api!.completeConnect("spotify", body);
      await this.finished();
    });
  }

  private spotifyPaste() {
    const url = this.field("redirect-url")?.value.trim();
    if (url) this.spotifyFinish({ redirect_url: url });
  }

  private disconnect(id: string) {
    void this.run(id, "Couldn't disconnect. Try again.", async () => {
      await this.api!.disconnect(id);
      await this.finished();
    });
  }

  private serviceControls(p: MusicProvider) {
    const remove = html`<button class="act" ?disabled=${this.busy} @click=${() => this.removeAdded(p)}>Remove</button>`;
    const waiting = this.linking === p.id;
    const done = waiting
      ? html`<button class="act primary" ?disabled=${this.busy} @click=${() => this.serviceDone(p.id)}>Done, I've logged in</button>` : nothing;
    // Stays while waiting: the sign-in tab may have been closed.
    const start = p.status !== "connected"
      ? html`<button class="act ${waiting ? "" : "primary"}" ?disabled=${this.busy} @click=${() => this.serviceStart(p.id)}>${p.status === "needs_reconnect" ? "Reconnect" : "Connect"}</button>`
      : nothing;
    return html`<div class="form">${done}${start}${remove}</div>`;
  }

  private serviceStart(id: string) {
    void this.run(id, "Couldn't start linking. Try again.", async () => {
      if (await startSignIn(this.api!, id)) this.linking = id;
      else await this.finished();
    });
  }

  private serviceDone(id: string) {
    void this.run(id, "Not linked yet. Finish logging in, then try again.", async () => {
      await this.api!.completeConnect(id, {});
      this.linking = null;
      await this.finished();
    });
  }

  private removeAdded(p: MusicProvider) {
    void this.run(p.id, "Couldn't remove it. Try again.", async () => {
      await this.api!.removeService(p.service_id!);
      if (this.linking === p.id) this.linking = null;
      await this.finished();
    });
  }

  private controls(p: MusicProvider) {
    if (!this.canEdit) return nothing;
    if (p.service_id !== undefined) return this.serviceControls(p);
    const label = p.status === "needs_reconnect" ? "Reconnect" : "Connect";
    if (p.id === "apple" && p.status !== "connected") {
      return html`<div class="form">
        <input name="apple-token" type="password" autocomplete="off" spellcheck="false"
          placeholder="Paste Music User Token" aria-label="Apple Music user token">
        <button class="act primary" ?disabled=${this.busy} @click=${() => this.connectApple()}>${label}</button></div>`;
    }
    if (p.id !== "spotify") return nothing;
    const devApp = p.own_app !== true ? this.devApp() : nothing;
    if (p.status === "connected" && this.wait === null) {
      // The own app reports "connected" by itself; only the Sonos link brings recommendations.
      return p.own_app === true && !p.capabilities?.includes("recommendations") ? this.sonosLink(SONOS_EXTRA, "Add Discover Weekly") : devApp;
    }
    if (this.wait === "relay") {
      return html`<p class="muted hint">Approve in the other tab; it comes back here when done.</p>
        <div class="form"><button class="act primary" ?disabled=${this.busy} @click=${() => void this.finished()}>I've approved it</button>
          <button class="act" @click=${() => { this.wait = null; }}>Cancel</button></div>
        <button class="link" ?disabled=${this.busy} @click=${() => this.spotifyDev(true)}>Trouble signing in? Use paste instead</button>`;
    }
    if (this.wait === "sonos") {
      return html`<p class="muted hint" role="status">Log in on the page that opened. This finishes by itself.</p>
        <div class="form"><button class="act" @click=${() => { this.wait = null; }}>Cancel</button></div>`;
    }
    if (this.wait === "paste") {
      return html`<p class="muted hint">After you approve, the browser shows a page that won't load (its address starts with 127.0.0.1).
          That is expected: copy the whole address from the address bar and paste it here.</p>
        <div class="form">
        <input name="redirect-url" type="url" autocomplete="off" placeholder="Paste the address you landed on" aria-label="Redirect address">
        <button class="act primary" ?disabled=${this.busy} @click=${() => this.spotifyPaste()}>Finish</button></div>`;
    }
    return html`${this.sonosLink(SONOS_LINE, `${label} Spotify`)}${devApp}`;
  }

  private sonosLink(line: string, action: string) {
    return html`<div class="form"><button class="act primary" ?disabled=${this.busy}
        @click=${() => this.spotifyStart({})}>${action}</button></div>
      <p class="muted hint">${line}</p>`;
  }

  private row(p: MusicProvider) {
    const err = this.error?.id === p.id ? this.error.text : null;
    const disc = this.canEdit && p.status !== "not_connected" && p.service_id === undefined
      ? html`<button class="act" ?disabled=${this.busy} @click=${() => this.disconnect(p.id)}>Disconnect</button>` : nothing;
    return html`<li><div class="line"><span class="n">${p.name}</span>
        <span class="s muted">${STATUS[p.status]}</span></div>
      ${this.controls(p)}
      ${p.status === "connected" && p.sonos_account === false && p.service_id === undefined
        ? html`<p class="muted hint">Save one ${p.name} favourite in the Sonos app so speakers can play from your account; until then it plays via share links.</p>`
        : nothing}
      ${disc !== nothing ? html`<div class="line">${disc}</div>` : nothing}
      ${err ? html`<p class="err" role="alert">${err}</p>` : nothing}</li>`;
  }

  render() {
    const stale = (this.list ?? []).filter((p) => p.status === "needs_reconnect");
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Music accounts"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Music accounts</h2><button class="close" @click=${this.close}>Close</button></div>
        ${stale.length ? html`<p class="banner" role="alert">${stale.map((p) => p.name).join(" and ")} needs reconnecting</p>` : nothing}
        <div class="scroll">
        ${this.failed ? html`<p class="muted" role="alert">Couldn't load your accounts.</p>
            <button class="act" data-retry @click=${(e: Event) => { retryFocus(e); void this.refresh(); }}>Try again</button>`
          : !this.list ? html`<p class="muted">Loading…</p>`
          : !this.list.length ? html`<p class="muted">No music services yet.</p>`
          : html`<ul>${this.list.map((p) => this.row(p))}</ul>`}
        <div class="links">
          ${this.canEdit ? html`<button class="more" @click=${() => this.emit("add-service")}>Add a service<span aria-hidden="true">${icon("chevronRight")}</span></button>` : nothing}
          <button class="more" @click=${() => this.emit("services")}>Other services on Sonos<span aria-hidden="true">${icon("chevronRight")}</span></button>
        </div></div>
      </div>
    </div>`;
  }
}
