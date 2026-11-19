import { ApiClient, HouseholdStore } from "@roomencore/client";
import themeCss from "../theme.css?inline";
import "../app-root";
import type { AppRoot } from "../app-root";
import { Actions } from "../actions";
import { haArtSrc, setArtBuilder } from "../art";
import { HaSocket, haFetch, type HassLike } from "./ha-transport";

export interface PanelConfig { type?: string; entry_id?: string }

/** The app's tokens, scoped to the card, then HA's theme variables mapped over them where they exist.
 *  Fonts: HA's own (no Geist files in the card). The card is the containing block for the app's fixed layers
 *  (transform), so sheets and the dock stay inside the panel rather than covering HA's sidebar. */
const STYLES = `${themeCss.replaceAll(":root", ":host").replace(/html, body \{[^}]*\}/, "")}
:host {
  display: block; position: relative; overflow: hidden; transform: translateZ(0);
  height: calc(100dvh - var(--header-height, 56px));
  --font: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, system-ui, sans-serif));
  --font-mono: var(--ha-font-family-code, ui-monospace, monospace);
  --bg: var(--primary-background-color, #0A1117);
  --fg: var(--primary-text-color, #EEF3F7);
  --fg-2: var(--secondary-text-color, rgb(238 243 247 / .68));
  --danger: var(--error-color, #D2604F);
  --track: color-mix(in srgb, var(--fg) 16%, transparent);
  --glass: color-mix(in srgb, var(--card-background-color, var(--bg)) 72%, transparent);
  background: var(--bg); color: var(--fg); font-family: var(--font); font-size: 17px; -webkit-font-smoothing: antialiased;
}
:host([dark]) { color-scheme: dark; --glass-edge: rgb(255 255 255 / .2); --scrim: rgb(0 0 0 / .45);
  --shadow-art: 0 30px 60px -14px rgb(0 0 0 / .6);
  --shadow-glass: inset 0 .5px 0 var(--glass-edge), 0 12px 28px -14px rgb(0 0 0 / .55); }
:host(:not([dark])) { color-scheme: light; --glass-edge: rgb(255 255 255 / .9); --scrim: rgb(15 26 34 / .25);
  --shadow-art: 0 24px 48px -16px rgb(15 26 34 / .35);
  --shadow-glass: inset 0 .5px 0 var(--glass-edge), 0 1px 2px rgb(15 26 34 / .06), 0 10px 24px -12px rgb(15 26 34 / .18); }
re-app { display: block; height: 100%; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
`;

/** `custom:roomencore-panel`: the RoomEncore app inside Home Assistant, talking to the server only through the
 *  integration's websocket commands. Meant for a panel view. */
export class RoomEncorePanel extends HTMLElement {
  private config: PanelConfig | null = null;
  private current: HassLike | null = null;
  private app: AppRoot;
  private connection: unknown = null;
  private store: HouseholdStore | null = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    this.app = document.createElement("re-app") as AppRoot;
    this.app.embedded = true;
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
    if (this.store && hass.connection !== this.connection) this.restart(); // a new HA connection: subscribe again
    else this.maybeStart();
  }

  get hass(): HassLike | null { return this.current; }

  getCardSize() { return 12; }

  connectedCallback() { this.maybeStart(); }

  disconnectedCallback() { this.stop(); }

  private restart() { this.stop(); this.maybeStart(); }

  private stop() {
    this.store?.stop(); // the app detaches its own store when it leaves the DOM; this covers a restart while mounted
    this.store = null;
  }

  private maybeStart() {
    if (this.store || !this.current || !this.config || !this.isConnected) return;
    const entry = this.config.entry_id;
    const hass = () => this.current!;
    this.connection = this.current.connection;
    const api = new ApiClient("", "ha", haFetch(hass, entry));
    const store = new HouseholdStore(api, (onMessage, onStatus) => new HaSocket(hass, entry, onMessage, onStatus));
    this.store = store;
    void this.loadArtKey(entry);
    this.app.attach(store, new Actions(store, api), api);
    void store.start();
  }

  /** Speaker art goes through HA's art view; the key unlocks it, since <img> can't send HA's bearer header. */
  private async loadArtKey(entry?: string) {
    try {
      const info = await this.current!.callWS<{ art_key: string }>(entry ? { type: "roomencore/info", entry_id: entry } : { type: "roomencore/info" });
      setArtBuilder(haArtSrc(info.art_key));
      this.app.requestUpdate();
    } catch { /* speaker art won't load; the rest works */ }
  }
}

if (!customElements.get("roomencore-panel")) customElements.define("roomencore-panel", RoomEncorePanel);

const w = window as unknown as { customCards?: Array<Record<string, unknown>> };
w.customCards ??= [];
if (!w.customCards.some((c) => c.type === "roomencore-panel")) {
  w.customCards.push({ type: "roomencore-panel", name: "RoomEncore", description: "Music for your rooms, in a panel view." });
}
