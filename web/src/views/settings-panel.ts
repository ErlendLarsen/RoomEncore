import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import type { ApiClient, AppSettings, Location } from "@roomencore/client";
import { parts, shared } from "../shared";
import { errorText } from "../error-text";
import { rowControls } from "./row-group";
import "./row-group";
import { DATE_FORMATS, loadAppearance, saveAppearance, type Appearance, type Background, type DateFormat, type Side } from "../appearance";
import "./settings-queue";
import "./settings-about";
import { COUNTRIES } from "../countries";
import "./home-editor";
import type { HomeEditor } from "./home-editor";

type Api = Pick<ApiClient, "settings" | "timezones" | "setLocation" | "setCountry" | "setHistoryEnabled" | "clearHistory" | "setTidyQueue"
  | "setPublicUrl" | "health" | "homeLayout" | "setHomeLayout" | "resetHomeLayout">;

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => regions.of(code.toUpperCase()) ?? code.toUpperCase();
const BY_NAME = COUNTRIES.map((code) => [code, countryName(code)] as const).sort((a, b) => a[1].localeCompare(b[1], "en"));

const SOURCE: Record<Location["source"], string> = {
  ha: "From Home Assistant", device: "From this device", manual: "Set by hand",
};

/** Settings: the way into Automations, the Home layout, location and timezone (used by time and sun
 *  automations), the country for Apple Music and play history.
 *  Fires `close`, `automations`, `party`, `pair-phone` and `appearance-change`. */
@customElement("re-settings")
export class SettingsPanel extends LitElement {
  static styles = [shared, parts, rowControls, css`
    .panel { border-radius: var(--r-sheet) var(--r-sheet) 0 0; padding: var(--s2) 0 0; display: flex; flex-direction: column;
      max-height: calc(var(--card-h, 100dvh) - var(--sa-t) - var(--s5)); overflow: hidden; }
    /* The header stays put and only the body scrolls, so the title row never needs a second glass layer of its own. */
    /* As a centred dialog it floats above the bottom edge, so it gives up that room too (else the title leaves the screen). */
    @media (min-width: 700px) and (min-height: 560px) { .panel { max-height: calc(var(--card-h, 100dvh) - var(--sa-t) - var(--sa-b) - 2 * var(--s5)); } }
    .body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 var(--s4) calc(var(--sa-b) + var(--s4)); }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s3); }
    .head { flex: none; display: flex; justify-content: space-between; align-items: center; padding: var(--s2) var(--s4); }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .close { padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    re-row-group { scroll-margin-top: var(--s7); }
    label { display: block; }
    re-home-editor { display: block; padding: var(--s2) var(--s3); }
    .hint { margin: calc(-1 * var(--s4)) var(--s3) var(--s5); font-size: 13px; }
    .err { margin: calc(-1 * var(--s4)) var(--s3) var(--s5); font-size: 13px; color: var(--danger); }
    .public { display: flex; gap: var(--s2); padding: var(--s2) var(--s3); }
    .public input { flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--s3); border-radius: 12px; border: 0;
      background: var(--track); color: var(--fg); font: inherit; }
  `];

  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) canEdit = true;
  /** Offer "Add a phone"; off in the HA card, where phones use the HA app. */
  @property({ type: Boolean }) pairing = true;
  /** In the HA panel the look comes from Home Assistant, so Appearance is hidden. */
  @property({ type: Boolean }) house = false;
  /** The wide layout: shows the Side column choice. */
  @property({ type: Boolean }) wide = false;
  @property({ attribute: false }) api: Api | null = null;
  @state() private side: Side = loadAppearance().side;
  @state() private background: Background = loadAppearance().background;
  @state() private data: AppSettings | null = null;
  @state() private zones: string[] = [];
  @state() private busy = false;
  @state() private error = "";
  @state() private addressError = "";
  @state() private countryError = "";

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) { const a = loadAppearance(); this.background = a.background; this.side = a.side; this.error = ""; this.addressError = ""; this.countryError = ""; void this.refresh(); }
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
    saveAppearance({ background });
    const a: Appearance = loadAppearance();
    this.background = background;
    this.dispatchEvent(new CustomEvent<Appearance>("appearance-change", { detail: a, bubbles: true, composed: true }));
  }

  private pickSide(side: Side) {
    saveAppearance({ side });
    this.side = side;
    this.dispatchEvent(new CustomEvent<Side>("side-change", { detail: side, bubbles: true, composed: true }));
  }

  private appearance() {
    const btn = (b: Background, label: string) => html`<button data-background=${b} aria-pressed=${this.background === b}
      @click=${() => this.pick(b)}>${label}</button>`;
    const sbtn = (v: Side, label: string) => html`<button data-side=${v} aria-pressed=${this.side === v}
      @click=${() => this.pickSide(v)}>${label}</button>`;
    return html`<re-row-group heading="Appearance" data-group="appearance"><re-row label="Background">
        <div class="seg" role="group" aria-label="Background">${btn("artwork", "Artwork")}${btn("plain", "Plain")}</div>
      </re-row>${this.wide ? html`<re-row label="Side column">
        <div class="seg" role="group" aria-label="Side column">${sbtn("favourites", "Favourites")}${sbtn("radio", "Radio")}</div>
      </re-row>` : nothing}</re-row-group>`;
  }

  /** Outside Appearance, so the HA panel has it too. */
  private dates() {
    const saved = loadAppearance().dates;
    return html`<re-row-group heading="Dates" data-group="dates"><re-row label="Date format">
        <select name="dates" aria-label="Date format" @change=${(e: Event) => this.pickDates((e.target as HTMLSelectElement).value as DateFormat)}>
          ${Object.entries(DATE_FORMATS).map(([v, label]) => html`<option value=${v} .selected=${v === saved}>${label}</option>`)}
        </select>
      </re-row></re-row-group>`;
  }

  private pickDates(dates: DateFormat) {
    saveAppearance({ dates });
    window.dispatchEvent(new Event("roomencore-dates"));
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
    return html`<re-row-group heading="Location" data-group="location">
        <re-row label="Coordinates" value=${l ? `${l.lat.toFixed(2)}, ${l.lon.toFixed(2)}` : "Not set"}></re-row>
        ${l ? html`<re-row label="Source" value=${SOURCE[l.source]} data-source></re-row>` : nothing}
        <re-row label="Timezone"><select name="tz" aria-label="Timezone" ?disabled=${!l || !this.canEdit || this.busy}
          @change=${(e: Event) => this.setTz((e.target as HTMLSelectElement).value)}>
          ${l ? nothing : html`<option value="">Timezone</option>`}
          ${zones.map((z) => html`<option value=${z} ?selected=${z === l?.tz}>${z.replaceAll("_", " ")}</option>`)}
        </select></re-row>
        ${this.canEdit ? html`<re-row label="Use this device's location" chevron data-device ?disabled=${this.busy}
          @click=${() => this.useDevice()}></re-row>` : nothing}
      </re-row-group>
      ${l ? nothing : html`<p class="muted hint">Not set. Sunrise and sunset automations need a location.</p>`}
      ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}`;
  }

  private async setCountry(code: string) {
    this.busy = true; this.countryError = "";
    try { this.data = await this.api!.setCountry(code || null); }
    catch { this.countryError = "Couldn't change the country."; } finally { this.busy = false; }
  }

  private country() {
    const saved = this.data?.country ?? "";
    const list = saved && !COUNTRIES.includes(saved) ? [[saved, countryName(saved)] as const, ...BY_NAME] : BY_NAME;
    const option = (code: string, name: string) =>
      html`<option value=${code} .selected=${live(code === saved)}>${name}</option>`;
    return html`<re-row-group heading="Country" data-group="country">
        <re-row label="Country"><select name="country" aria-label="Country" ?disabled=${!this.data || !this.canEdit || this.busy}
          @change=${(e: Event) => void this.setCountry((e.target as HTMLSelectElement).value)}>
          ${option("", "Automatic")}${list.map(([code, name]) => option(code, name))}
        </select></re-row>
      </re-row-group>
      <p class="muted hint">Used by Home Assistant's search action, and for Apple Music when you're not signed in. Signed in, the app uses your account's country.</p>
      ${this.countryError ? html`<p class="err" role="alert">${this.countryError}</p>` : nothing}`;
  }

  private async toggleHistory(enabled: boolean) {
    this.busy = true; this.error = "";
    try { this.data = await this.api!.setHistoryEnabled(enabled); }
    catch { this.error = "Couldn't change play history."; await this.refresh(); } finally { this.busy = false; }
  }

  private async toggleTidy(enabled: boolean) {
    this.busy = true; this.error = "";
    try { this.data = await this.api!.setTidyQueue(enabled); }
    catch { this.error = "Couldn't change the queue setting."; await this.refresh(); } finally { this.busy = false; }
  }

  private played() {
    const off = !this.canEdit || this.busy || !this.data;
    return html`<re-row-group heading="Played songs" data-group="played">
      <label><re-row label="Remove played songs">
        <input type="checkbox" class="switch" name="tidy" .checked=${live(this.data?.tidy_queue ?? true)}
          ?disabled=${off} @change=${(e: Event) => void this.toggleTidy((e.target as HTMLInputElement).checked)}></re-row></label>
    </re-row-group>
    <p class="muted hint">Songs leave the queue after they have played, so it starts at the current song. Not with shuffle or repeat on.</p>`;
  }

  private async clearHistory() {
    if (!confirm("Clear all play history? This can't be undone.")) return;
    this.busy = true; this.error = "";
    try { await this.api!.clearHistory(); } catch { this.error = "Couldn't clear play history."; } finally { this.busy = false; }
  }

  private history() {
    const off = !this.canEdit || this.busy || !this.data;
    return html`<re-row-group heading="Play history" data-group="history">
      <label><re-row label="Remember what's played">
        <input type="checkbox" class="switch" name="history" .checked=${live(this.data?.history_enabled ?? true)}
          ?disabled=${off} @change=${(e: Event) => void this.toggleHistory((e.target as HTMLInputElement).checked)}></re-row></label>
      <re-row label="Clear play history" chevron data-clear-history ?disabled=${off}
        @click=${() => void this.clearHistory()}></re-row>
    </re-row-group>`;
  }

  private async saveAddress(e: Event) {
    e.preventDefault();
    const url = this.renderRoot.querySelector<HTMLInputElement>("[name=public_url]")!.value.trim();
    this.busy = true; this.addressError = "";
    try { this.data = await this.api!.setPublicUrl(url || null); }
    catch (e) { this.addressError = errorText(e, "Couldn't save the address. Use http:// or https:// with no path."); }
    finally { this.busy = false; }
  }

  private address() {
    const off = !this.canEdit || this.busy || !this.data;
    return html`<re-row-group heading="Address for QR codes" data-group="address">
        <form class="public" @submit=${this.saveAddress}>
          <input name="public_url" type="url" inputmode="url" placeholder="http://192.168.1.5:8584" aria-label="Address for QR codes"
            .value=${this.data?.public_url ?? ""} ?disabled=${off} />
          <button class="act" ?disabled=${off}>Save</button></form>
      </re-row-group>
      <p class="muted hint">Party links and phone pairing start with this. Leave empty to find the server's address automatically.</p>
      ${this.addressError ? html`<p class="err" role="alert">${this.addressError}</p>` : nothing}`;
  }

  /** Scroll the sheet to a group, such as "home". */
  async showGroup(name: string): Promise<void> {
    await this.updateComplete;
    this.renderRoot.querySelector(`[data-group="${name}"]`)?.scrollIntoView({ block: "start" });
  }

  render() {
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label="Settings"
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head"><h2>Settings</h2><button class="close" @click=${this.close}>Close</button></div>
        <div class="body">
        ${this.house ? nothing : this.appearance()}
        <re-row-group heading="Home" data-group="home">
          <re-home-editor .api=${this.api} .canEdit=${this.canEdit}></re-home-editor>
        </re-row-group>
        ${this.location()}
        ${this.country()}
        ${this.dates()}
        ${this.history()}
        <re-settings-queue></re-settings-queue>
        ${this.played()}
        <re-row-group heading="Party" data-group="party">
          <re-row label="Party mode" chevron data-party @click=${() => this.emit("party")}></re-row>
        </re-row-group>
        ${this.address()}
        ${this.pairing ? html`<re-row-group heading="Phones" data-group="phones">
          <re-row label="Add a phone" chevron data-pair-phone @click=${() => this.emit("pair-phone")}></re-row>
        </re-row-group>` : nothing}
        <re-row-group heading="Automations" data-group="automations">
          <re-row label="Automations" chevron data-automations @click=${() => this.emit("automations")}></re-row>
        </re-row-group>
        <re-settings-about .api=${this.api}></re-settings-about>
        </div>
      </div>
    </div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-settings": SettingsPanel } }
