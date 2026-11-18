import { LitElement, css, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ApiClient, HouseholdStore, StateSocket } from "@roomencore/client";
import { TOKEN_KEY, readToken } from "./pairing";
import { icon } from "./icons";
import { shared } from "./shared";
import "./views/pairing-view";

const BANNER_DELAY_MS = 2000;
const TABS = [["home", "Home"], ["search", "Search"], ["books", "Library"]] as const;
type Tab = (typeof TABS)[number][0];

type StoreLike = Pick<HouseholdStore, "subscribe" | "stop" | "start" | "status" | "state" | "selectedGroupId">;

/** Pairing until a token works, then the shell: room pill, content, mini player slot, bottom tabs. */
@customElement("re-app")
export class AppRoot extends LitElement {
  static styles = [shared, css`
    :host { display: block; min-height: 100dvh; position: relative; isolation: isolate; }
    .ambient { position: fixed; inset: -80px; z-index: -1; filter: blur(50px) saturate(1.3);
      background: radial-gradient(70% 45% at 30% 15%, rgb(var(--art)) 0%, rgb(var(--art) / .35) 55%, transparent 100%);
      transition: background var(--t-art) var(--ease-out); }
    header { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; justify-content: space-between;
      padding: calc(env(safe-area-inset-top) + var(--s2)) var(--s4) var(--s2); }
    .pill { min-height: 36px; padding: 0 var(--s3); border-radius: 999px; font-size: 13px; --icon: 16px; }
    main { padding: 0 var(--s4) calc(140px + env(safe-area-inset-bottom)); }
    h1 { font-size: 20px; font-weight: 500; letter-spacing: -.02em; margin: var(--s2) 0 var(--s3); }
    .dock { position: fixed; left: var(--s2); right: var(--s2); bottom: calc(env(safe-area-inset-bottom) + var(--s2));
      z-index: 20; display: grid; gap: var(--s2); }
    nav { display: flex; justify-content: space-around; padding: var(--s1) 0; border-radius: 18px; }
    nav button { flex-direction: column; gap: 2px; font-size: 11px; color: var(--fg-2); min-width: 64px; }
    nav button[aria-current="page"] { color: var(--fg); }
    [role=status] { position: fixed; top: calc(env(safe-area-inset-top) + 56px); left: 50%; transform: translateX(-50%);
      z-index: 30; display: flex; gap: var(--s2); align-items: center; padding: var(--s2) var(--s4);
      border-radius: 999px; font-size: 13px; --icon: 16px; }
  `];

  @state() private store: StoreLike | null = null;
  @state() private tab: Tab = "home";
  @state() private offline = false;
  @state() private paired = false;
  private unsubscribe: (() => void) | null = null;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  connectedCallback() {
    super.connectedCallback();
    const token = readToken(location, localStorage, history);
    if (token) this.connect(token);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.detach();
  }

  /** Build the real client for this origin and attach it. */
  connect(token: string) {
    const api = new ApiClient(location.origin, token);
    const wsUrl = `${location.origin.replace(/^http/, "ws")}/api/v1/ws`;
    const store = new HouseholdStore(api, (onMessage, onStatus) => new StateSocket(wsUrl, token, { onMessage, onStatus }));
    this.attach(store);
    void store.start();
  }

  /** Attach a store (tests pass a fake). */
  attach(store: StoreLike) {
    this.detach();
    this.store = store;
    this.paired = true;
    this.unsubscribe = store.subscribe((e) => {
      if (e.type === "auth_required") return this.unpair();
      if (e.type === "change") this.onStatus();
      this.requestUpdate();
    });
    this.onStatus();
  }

  private detach() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.store?.stop();
    this.store = null;
    this.clearBanner();
  }

  private unpair() {
    localStorage.removeItem(TOKEN_KEY);
    this.detach();
    this.paired = false;
  }

  private onStatus() {
    const down = this.store?.status === "connecting" || this.store?.status === "closed";
    if (!down) return this.clearBanner();
    this.bannerTimer ??= setTimeout(() => { this.offline = true; }, BANNER_DELAY_MS);
  }

  private clearBanner() {
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = null;
    this.offline = false;
  }

  render() {
    if (!this.paired || !this.store) {
      return html`<div class="ambient"></div><re-pairing @paired=${(e: CustomEvent<string>) => this.connect(e.detail)}></re-pairing>`;
    }
    const s = this.store.state;
    const id = this.store.selectedGroupId;
    const group = id ? s?.groups[id] : undefined;
    return html`
      <div class="ambient"></div>
      ${this.offline ? html`<div role="status" class="glass">${icon("wifiOff")} Reconnecting…</div>` : nothing}
      <header>
        <button class="pill glass" aria-label="Choose room">${icon("speaker")}<span>${group?.name ?? "No rooms"}</span>${icon("chevronDown")}</button>
      </header>
      <main>
        <h1>${TABS.find(([t]) => t === this.tab)![1]}</h1>
        ${this.tab === "home" ? nothing : html`<p class="muted">Coming with music search.</p>`}
      </main>
      <div class="dock">
        <slot name="mini"></slot>
        <nav class="glass" aria-label="Main">
          ${TABS.map(([t, label]) => html`<button aria-current=${this.tab === t ? "page" : "false"} @click=${() => { this.tab = t; }}>${icon(t)}${label}</button>`)}
        </nav>
      </div>`;
  }
}
