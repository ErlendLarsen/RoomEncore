import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import type { ApiClient, AppSettings, Location } from "@roomencore/client";
import { parts, shared } from "../shared";
import { loadAppearance, saveAppearance, type Appearance, type Background } from "../appearance";
import "./home-editor";
import type { HomeEditor } from "./home-editor";

type Api = Pick<ApiClient, "settings" | "timezones" | "setLocation" | "setHistoryEnabled" | "clearHistory"
  | "homeLayout" | "setHomeLayout" | "resetHomeLayout">;

const SOURCE: Record<Location["source"], string> = {
  ha: "From Home Assistant", device: "From this device", manual: "Set by hand",
};

/** Settings: the way into Automations, the Home layout, location and timezone (used by time and sun
 *  automations) and play history.
 *  Fires `close`, `automations`, `party`, `pair-phone` and `appearance-change`. */
@customElement("re-settings")
export class SettingsPanel extends LitElement {
  static styles = [shared, parts, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { display: flex; justify-content: space-between; align-items: center; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    h3 { margin: var(--s4) 0 var(--s2); font-size: 13px; font-weight: 500; color: var(--fg-2); text-transform: uppercase; letter-spacing: .04em; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 44px; }
    select { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    .switch { width: 22px; height: 22px; accent-color: var(--fg); margin: 0; }
    .act { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; font-weight: 500; background: var(--track); white-space: nowrap; }
    .nav { width: 100%; justify-content: space-between; display: flex; align-items: center; min-height: 52px;
      padding: 0 var(--s3); border-radius: var(--r-tile); background: var(--track); font-size: 17px; }
    .seg { display: flex; flex: none; padding: 2px; margin: 0; border-radius: 10px; background: var(--track); }
    .seg button { min-height: 44px; padding: 0 var(--s4); border-radius: 8px; font-size: 15px; font-weight: 500; color: var(--fg-2);
      transition: transform var(--t-press) var(--ease-out), background var(--t-state) var(--ease-out), color var(--t-state) var(--ease-out); }
    .seg button[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    .hint { margin: var(--s1) 0 0; font-size: 13px; }
    .err { margin: var(--s2) 0 0; font-size: 13px; color: var(--danger); }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) canEdit = true;
  /** Offer "Add a phone"; off in the HA card, where phones use the HA app. */
  @property({ type: Boolean }) pairing = true;
  /** In the HA panel the look comes from Home Assistant, so Appearance is hidden. */
  @property({ type: Boolean }) house = false;
  @property({ attribute: false }) api: Api | null = null;
  @state() private background: Background = loadAppearance().background;
  @state() private data: AppSettings | null = null;
  @state() private zones: string[] = [];
  @state() private busy = false;
  @state() private error = "";

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { this.background = loadAppearance().background; this.error = ""; void this.refresh(); }
  }

  /** Reload (also called by the app on `settings_changed`). */
  async refresh() {
    if (!this.api) return;
    void this.renderRoot.querySelector<HomeEditor>("re-home-editor")?.refresh();
    try {
      const [data, zones] = await Promise.all([this.api.settings(), this.zones.length ? this.zones : this.api.timezones()]);
      this.data = data; this.zones = zones;
    } catch { /* keep what we have */ }
  }

  private emit(type: string) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true })); }
  private pick(background: Background) {
    const a: Appearance = { ...loadAppearance(), background };
    saveAppearance(a);
    this.background = background;
    this.dispatchEvent(new CustomEvent<Appearance>("appearance-change", { detail: a, bubbles: true, composed: true }));
  }

  private appearance() {
    const btn = (b: Background, label: string) => html`<button data-background=${b} aria-pressed=${this.background === b}
      @click=${() => this.pick(b)}>${label}</button>`;
    return html`<h3>Appearance</h3>
      <div class="row"><span>Background</span>
        <div class="seg" role="group" aria-label="Background">${btn("artwork", "Artwork")}${btn("plain", "Plain")}</div></div>`;
  }

  private close = () => this.emit("close");

  private async save(l: Location, fail: string) {
    this.busy = true; this.error = "";
    try { await this.api!.setLocation(l); await this.refresh(); } catch { this.error = fail; } finally { this.busy = false; }
  }

  private setTz(tz: string) {
    const l = this.data?.location;
    if (l && tz !== l.tz) void this.save({ lat: l.lat, lon: l.lon, tz, source: "manual" }, "Couldn't change the timezone.");
  }

  private useDevice() {
    const geo = navigator.geolocation;
    if (!geo) { this.error = "This browser can't share its location."; return; }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    geo.getCurrentPosition(
      (p) => void this.save({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4), tz, source: "device" },
        "Couldn't save the location."),
      () => { this.error = "Location permission was denied."; },
      { maximumAge: 600_000, timeout: 15_000 },
    );
  }

  private location() {
    const l = this.data?.location;
    const zones = l && !this.zones.includes(l.tz) ? [l.tz, ...this.zones] : this.zones;
    return html`<h3>Location</h3>
      ${l ? html`<div class="row"><span>${l.lat.toFixed(2)}, ${l.lon.toFixed(2)}</span>
          <span class="muted" data-source>${SOURCE[l.source]}</span></div>`
        : html`<p class="muted hint">Not set. Sunrise and sunset automations need a location.</p>`}
      <div class="row"><select name="tz" aria-label="Timezone" ?disabled=${!l || !this.canEdit || this.busy}
          @change=${(e: Event) => this.setTz((e.target as HTMLSelectElement).value)}>
          ${l ? nothing : html`<option value="">Timezone</option>`}
          ${zones.map((z) => html`<option value=${z} ?selected=${z === l?.tz}>${z.replaceAll("_", " ")}</option>`)}
        </select></div>
      ${this.canEdit ? html`<div class="row"><button class="act" data-device ?disabled=${this.busy}
          @click=${() => this.useDevice()}>Use this device's location</button></div>` : nothing}
      ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}`;
  }

  private async toggleHistory(enabled: boolean) {
    this.busy = true; this.error = "";
    try { this.data = await this.api!.setHistoryEnabled(enabled); }
    catch { this.error = "Couldn't change play history."; await this.refresh(); } finally { this.busy = false; }
  }

  private async clearHistory() {
    if (!confirm("Clear all play history? This can't be undone.")) return;
    this.busy = true; this.error = "";
    try { await this.api!.clearHistory(); } catch { this.error = "Couldn't clear play history."; } finally { this.busy = false; }
  }

  private history() {
    const off = !this.canEdit || this.busy || !this.data;
    return html`<h3>Play history</h3>
      <label class="row"><span>Remember what's played</span>
        <input type="checkbox" class="switch" name="history" .checked=${live(this.data?.history_enabled ?? true)}
          ?disabled=${off} @change=${(e: Event) => void this.toggleHistory((e.target as HTMLInputElement).checked)}></label>
      <div class="row"><button class="act" data-clear-history ?disabled=${off}
          @click=${() => void this.clearHistory()}>Clear play history</button></div>`;
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Settings"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Settings</h2><button class="close" @click=${this.close}>Close</button></div>
        ${this.house ? nothing : this.appearance()}
        <h3>Automations</h3>
        <button class="nav" data-automations @click=${() => this.emit("automations")}>Automations<span class="muted">›</span></button>
        <h3>Party</h3>
        <button class="nav" data-party @click=${() => this.emit("party")}>Party mode<span class="muted">›</span></button>
        ${this.pairing ? html`<h3>Phones</h3>
          <button class="nav" data-pair-phone @click=${() => this.emit("pair-phone")}>Add a phone<span class="muted">›</span></button>`
          : nothing}
        <h3>Home</h3>
        <re-home-editor .api=${this.api} .canEdit=${this.canEdit}></re-home-editor>
        ${this.location()}
        ${this.history()}
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-settings": SettingsPanel } }
