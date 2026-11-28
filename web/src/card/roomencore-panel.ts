import themeCss from "../theme.css?inline";
import "../app-root";
import "./now-playing-card";
import "./queue-card";
import "./search-card";
import "./playlist-card";
import "./media-card";
import "./party-card";
import "./player-card";
import "./volume-card";
import "./pill-card";
import type { AppRoot } from "../app-root";
import { acquireSession, storeView, type CardSession } from "./card-session";
import type { HassLike } from "./ha-transport";

export interface PanelConfig { type?: string; entry_id?: string }

/** The app's tokens, scoped to the card, then the House dashboard's look over them: always dark (#0e1118), SF type,
 *  no blur (iPad 6), sheets in the House sheet colour. The card is the containing block for the app's fixed layers
 *  (transform), so sheets and the rail stay inside the card rather than covering HA's sidebar or the House pages. */
const STYLES = `${themeCss.replaceAll(":root", ":host").replace(/html, body \{[^}]*\}/, "")}
:host, :host(:not([dark])) {
  display: block; position: relative; overflow: hidden; transform: translateZ(0);
  container-type: inline-size;
  /* HA's view container pads by header + safe-top above us and by safe-bottom below us. Fit under the first and
     pull over the second, so the Music page (not HA's background) reaches the bottom edge on iPhone. */
  /* --card-h: the dashboard's stage sizes its cover from it, so the controls always fit. */
  --card-h: calc(100dvh - var(--header-height, 56px) - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)));
  height: var(--card-h);
  margin-bottom: calc(-1 * var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));
  color-scheme: dark;
  --font: -apple-system, "SF Pro Text", system-ui, sans-serif;
  --font-display: -apple-system, "SF Pro Display", system-ui, sans-serif;
  --font-mono: var(--font);
  --bg: #0e1118; --fg: #fff; --fg-2: rgb(255 255 255 / .7); --danger: #e0715e;
  --track: rgb(255 255 255 / .16);
  --glass: #1a1f2b; --glass-edge: transparent; --blur: none;
  --scrim: rgb(0 0 0 / .5);
  --shadow-art: 0 30px 60px -14px rgb(0 0 0 / .6);
  --shadow-glass: 0 20px 60px rgb(0 0 0 / .45);
  --r-tile: 14px; --r-panel: 18px;
  background: var(--bg); color: var(--fg); font-family: var(--font); font-size: 17px; -webkit-font-smoothing: antialiased;
}
re-app { display: block; height: 100%; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
re-app::-webkit-scrollbar { display: none; }
`;

/** `custom:roomencore-panel`: the RoomEncore app inside Home Assistant, talking to the server only through the
 *  integration's websocket commands. Meant for a panel view. */
export class RoomEncorePanel extends HTMLElement {
  private config: PanelConfig | null = null;
  private current: HassLike | null = null;
  private app: AppRoot;
  private connection: unknown = null;
  private session: CardSession | null = null;
  private unlisten: (() => void) | null = null;
  /** True while the app holds the session's store (it drops it itself when the server refuses). */
  private attached = false;
  /** Bumped on stop, so a start still awaiting the art key gives up. */
  private gen = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    this.app = document.createElement("re-app") as AppRoot;
    this.app.embedded = true;
    this.app.house = true;
    this.app.canEdit = false;
    root.append(style, this.app);
  }

  setConfig(config: PanelConfig) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.entry_id !== undefined && (typeof config.entry_id !== "string" || !config.entry_id)) {
      throw new Error("entry_id must be a non-empty string");
    }
    const changed = this.config !== null && this.config.entry_id !== config.entry_id;
    this.config = { ...config };
    if (changed) this.restart();
  }

  set hass(hass: HassLike) {
    this.current = hass;
    this.app.canEdit = hass.user?.is_admin === true;
    this.toggleAttribute("dark", hass.themes?.darkMode ?? true);
    if (this.session && hass.connection !== this.connection) this.restart(); // a new HA connection: subscribe again
    else if (this.session) this.session.setHass(hass);
    else this.maybeStart();
  }

  get hass(): HassLike | null { return this.current; }

  getCardSize() { return 12; }

  /** Show the group that holds this speaker (its RoomEncore name, any case). For dashboards that open the card from a speaker. */
  showSpeaker(name: string) { this.app.showSpeaker(name); }

  connectedCallback() { this.maybeStart(); }

  disconnectedCallback() { this.stop(); }

  private restart() { this.stop(); this.maybeStart(); }

  /** Also cancels a start still waiting for the art key. */
  private stop() {
    this.gen++;
    this.unlisten?.();
    this.unlisten = null;
    this.session?.release();
    this.session = null;
    this.attached = false;
  }

  private maybeStart() {
    if (this.session || !this.current || !this.config || !this.isConnected) return;
    this.connection = this.current.connection;
    const session = this.session = acquireSession(this.current, this.config.entry_id);
    // The server refused the token (the app already dropped its store), or a retry began: attach again.
    this.unlisten = session.onChange(() => {
      if (session.refused) this.attached = false;
      else if (!this.attached) this.attach(session);
    });
    const gen = ++this.gen;
    void session.artReady.then(() => { if (gen === this.gen && !session.refused) this.attach(session); });
  }

  private attach(session: CardSession) {
    this.attached = true;
    this.app.attach(storeView(session.store), session.actions, session.api);
  }
}

if (!customElements.get("roomencore-panel")) customElements.define("roomencore-panel", RoomEncorePanel);

const w = window as unknown as { customCards?: Array<Record<string, unknown>> };
w.customCards ??= [];
if (!w.customCards.some((c) => c.type === "roomencore-panel")) {
  w.customCards.push({ type: "roomencore-panel", name: "RoomEncore", description: "Music for your speakers, in a panel view." });
}
