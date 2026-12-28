import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { ApiClient, MediaItem, Repeat, Speaker, Scene, SceneDraft, SceneSpeaker, Track } from "@roomencore/client";
import { icon } from "../icons";
import { parts, shared } from "../shared";
import { cover, pct } from "./bits";
import "./eq-controls";
import type { EqChange } from "./eq-controls";

type Api = Pick<ApiClient, "favorites" | "playlists" | "createScene" | "updateScene" | "deleteScene">;
const SLEEP_PRESETS = [15, 30, 45, 60, 90, 120];
const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };

/** Create or edit a scene: name, speakers with the volume each starts at, what plays, and play mode. Sliders only edit the
 *  draft; nothing reaches a speaker until the scene is played. Fires `saved` and `close`. */
@customElement("re-scene-editor")
export class SceneEditor extends LitElement {
  static styles = [shared, parts, css`
    :host([house]) * { scrollbar-width: none; }
    :host([house]) *::-webkit-scrollbar { display: none; }
    .panel { max-height: calc(var(--card-h, 100dvh) * .88); display: flex; flex-direction: column; border-radius: var(--r-sheet) var(--r-sheet) 0 0;
      padding: var(--s2) 0 0; }
    .grip { width: 36px; height: 4px; border-radius: 2px; background: var(--track); margin: 0 auto var(--s2); flex: none; }
    .head { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 var(--s4); flex: none; }
    h2 { margin: 0; font-size: 17px; font-weight: 500; }
    .cancel { justify-self: start; padding: 0 var(--s2); margin-left: calc(-1 * var(--s2)); font-size: 17px; }
    .save { justify-self: end; padding: 0 var(--s4); border-radius: 999px; background: var(--fg); color: var(--bg); font-weight: 500; }
    .body { overflow-y: auto; overscroll-behavior: contain; padding: var(--s3) var(--s4) calc(var(--sa-b) + var(--s4)); }
    h3 { margin: var(--s4) 0 var(--s2); font-size: 15px; font-weight: 500; }
    .name { box-sizing: border-box; width: 100%; height: 44px; padding: 0 var(--s4); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none; }
    .name::placeholder { color: var(--fg-2); }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s1); }
    /* The group sheet's tick row: the whole row is the label, tinted when ticked. */
    .speaker { border-radius: var(--r-tile); transition: background var(--t-state) var(--ease-out); }
    .speaker:has(:checked) { background: rgb(var(--art) / .3); }
    .speaker label { display: flex; align-items: center; gap: var(--s3); min-height: 48px; padding: 0 var(--s2); cursor: pointer; }
    .speaker .vol { padding: 0 var(--s2) var(--s2); }
    .n { flex: 1; min-width: 0; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .s { font-size: 13px; }
    .vol { display: grid; grid-template-columns: 22px 1fr 28px; align-items: center; gap: var(--s3); padding-bottom: var(--s2);
      --icon: 18px; color: var(--fg-2); }
    .vol .mono { font-size: 13px; text-align: right; color: var(--fg); }
    .pick { box-sizing: border-box; width: 100%; height: 44px; padding: 0 var(--s3); border: 0; border-radius: 12px;
      background: var(--track); color: var(--fg); font: inherit; font-size: 16px; }
    .field { display: grid; gap: var(--s1); margin-bottom: var(--s2); font-size: 13px; }
    .eqpart { padding: 0 var(--s2) var(--s2); display: grid; gap: var(--s2); }
    .eqpart select { height: 44px; }
    .missing { display: flex; align-items: center; gap: var(--s3); min-height: 48px; padding: 0 var(--s2); }
    .missing .n { color: var(--fg-2); }
    .src { width: 100%; justify-content: flex-start; gap: var(--s3); min-height: 56px; padding: 0 var(--s2);
      border-radius: var(--r-tile); text-align: left; }
    .src[aria-pressed=true] { background: rgb(var(--art) / .3); }
    .src .art { width: 40px; height: 40px; --icon: 18px; }
    .src .t { flex: 1; min-width: 0; display: grid; }
    .src .t b { font-weight: 400; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .src .t span { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .src .tick { --icon: 20px; }
    .note { margin: var(--s2); font-size: 15px; }
    .mode { display: flex; gap: var(--s2); }
    .toggle { padding: 0 var(--s4); border-radius: 999px; background: var(--track); font-size: 15px; --icon: 18px; }
    .toggle[aria-pressed=true] { background: var(--fg); color: var(--bg); }
    .danger { margin-top: var(--s5); display: flex; gap: var(--s2); }
    .del { flex: 1; border-radius: 999px; font-size: 15px; font-weight: 500; color: var(--danger); background: var(--track); }
    .del[data-confirm] { background: var(--danger); color: var(--bg); }
    .keep { padding: 0 var(--s4); border-radius: 999px; font-size: 15px; background: var(--track); }
    .err { margin: var(--s3) 0 0; font-size: 13px; color: var(--danger); }
  `];

  /** House mode (the HA card): no scrollbars. */
  @property({ type: Boolean, reflect: true }) house = false;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ attribute: false }) scene: Scene | null = null;
  @property({ attribute: false }) speakers: Speaker[] = [];
  @property({ attribute: false }) api: Api | null = null;
  @state() private name = "";
  @state() private picks: SceneSpeaker[] = [];
  @state() private missing: string[] = [];
  @state() private coord = "";
  @state() private source: MediaItem | null = null;
  @state() private shuffle = false;
  @state() private repeat: Repeat = "off";
  @state() private crossfade: boolean | null = null;
  @state() private sleepMin: number | null = null;
  @state() private favs: MediaItem[] = [];
  @state() private lists: MediaItem[] = [];
  @state() private loadFailed = false;
  @state() private loaded = false;
  @state() private confirming = false;
  @state() private busy = false;
  @state() private error = "";

  /** The options are built from the stored value, so select it once they exist. */
  updated() {
    const sel = this.renderRoot.querySelector<HTMLSelectElement>("[data-sleep]");
    if (sel) sel.value = this.sleepMin === null ? "" : String(this.sleepMin);
  }

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) this.reset();
  }

  /** Start from the scene as saved (or empty) each time the sheet opens. */
  private reset() {
    const s = this.scene, known = new Set(this.speakers.map((r) => r.id));
    this.name = s?.name ?? "";
    this.picks = (s?.speakers ?? []).filter((r) => known.has(r.speaker_id)).map((r) => ({ ...r }));
    this.missing = (s?.speakers ?? []).filter((r) => !known.has(r.speaker_id)).map((r) => r.speaker_id);
    this.coord = s?.coordinator_speaker_id ?? "";
    this.source = s?.source ?? null;
    this.shuffle = s?.shuffle ?? false;
    this.repeat = s?.repeat ?? "off";
    this.crossfade = s?.crossfade ?? null;
    this.sleepMin = s?.sleep_timer_min ?? null;
    this.confirming = false; this.busy = false; this.error = "";
    void this.load();
  }

  private async load() {
    this.loadFailed = false; this.loaded = false;
    try {
      const [favs, lists] = await Promise.all([this.api!.favorites(), this.api!.playlists()]);
      this.favs = favs ?? []; this.lists = lists ?? []; this.loaded = true;
    } catch { this.loadFailed = true; }
  }

  private fire(name: string) { this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true })); }
  private close = () => this.fire("close");

  private toggle(r: Speaker, on: boolean) {
    this.picks = on ? [...this.picks, { speaker_id: r.id, volume: r.volume }] : this.picks.filter((p) => p.speaker_id !== r.id);
  }

  private setVolume(id: string, volume: number) {
    this.picks = this.picks.map((p) => (p.speaker_id === id ? { ...p, volume } : p));
  }

  private setEq(id: string, eq: EqChange | null) {
    this.picks = this.picks.map((p) => p.speaker_id !== id ? p
      : eq === null ? { ...p, bass: null, treble: null, loudness: null }
      : { ...p, bass: p.bass ?? 0, treble: p.treble ?? 0, loudness: p.loudness ?? true, ...eq });
  }

  private draft(): SceneDraft | null {
    const name = this.name.trim();
    if (!name || !this.picks.length) return null;
    const coord = this.picks.some((p) => p.speaker_id === this.coord) ? this.coord : this.picks[0]!.speaker_id;
    const speakers = this.picks.map((p) => ({ ...p, bass: p.bass ?? null, treble: p.treble ?? null, loudness: p.loudness ?? null }));
    return { name, speakers, coordinator_speaker_id: coord, source: this.source, shuffle: this.shuffle, repeat: this.repeat,
      crossfade: this.crossfade, sleep_timer_min: this.sleepMin };
  }

  private async run(call: (api: Api) => Promise<unknown>, failure: string) {
    if (!this.api || this.busy) return;
    this.busy = true; this.error = "";
    try { await call(this.api); this.fire("saved"); this.close(); } catch { this.error = failure; }
    finally { this.busy = false; }
  }

  private save() {
    const d = this.draft(), id = this.scene?.id;
    if (d) void this.run((api) => (id ? api.updateScene(id, d) : api.createScene(d)), "Couldn't save the scene. Try again.");
  }

  private askDelete() {
    const id = this.scene?.id;
    if (!this.confirming) { this.confirming = true; return; }
    if (id) void this.run((api) => api.deleteScene(id), "Couldn't delete the scene. Try again.");
  }

  private speakerRow(r: Speaker) {
    const pick = this.picks.find((p) => p.speaker_id === r.id);
    return html`<li class="speaker" data-speaker=${r.id}>
      <label><input type="checkbox" .checked=${!!pick} @change=${(e: Event) => this.toggle(r, (e.target as HTMLInputElement).checked)} />
        <span class="n">${r.name}</span>${r.available ? nothing : html`<span class="s muted">offline</span>`}</label>
      ${pick ? html`<div class="vol">${icon("volume")}
        <input type="range" min="0" max="100" .value=${String(pick.volume)} style=${pct(pick.volume, 100)}
          aria-label="Starting volume for ${r.name}" @input=${(e: Event) => this.setVolume(r.id, Number((e.target as HTMLInputElement).value))} />
        <span class="num">${pick.volume}</span></div>
        <div class="eqpart"><select class="pick" data-eq-mode aria-label="EQ for ${r.name}"
            @change=${(e: Event) => this.setEq(r.id, (e.target as HTMLSelectElement).value === "set" ? {} : null)}>
          <option value="leave" .selected=${pick.bass == null}>EQ: leave as is</option>
          <option value="set" .selected=${pick.bass != null}>EQ: set</option></select>
          ${pick.bass != null ? html`<re-eq-controls .bass=${pick.bass} .treble=${pick.treble ?? 0} .loudness=${pick.loudness ?? true}
            label=${r.name} @eq=${(e: CustomEvent<EqChange>) => this.setEq(r.id, e.detail)}></re-eq-controls>` : nothing}
        </div>` : nothing}
    </li>`;
  }

  private sourceRow(m: MediaItem) {
    const on = this.source?.uri === m.uri;
    const sub = m.kind === "station" ? "Radio" : m.kind === "playlist" ? "Sonos playlist" : (m.subtitle ?? "Favourite");
    return html`<li><button class="src" data-src aria-pressed=${on ? "true" : "false"} @click=${() => { this.source = m; }}>
      ${cover({ art_url: m.art_url } as Track)}
      <span class="t"><b>${m.title}</b><span class="muted">${sub}</span></span>
      ${on ? html`<span class="tick">${icon("check")}</span>` : nothing}
    </button></li>`;
  }

  private sources() {
    const all = [...this.favs, ...this.lists];
    const saved = this.source && !all.some((m) => m.uri === this.source!.uri) ? [this.source] : [];
    return html`<h3>Plays</h3>
      <ul><li><button class="src" data-src-none aria-pressed=${this.source ? "false" : "true"} @click=${() => { this.source = null; }}>
          <span class="t"><b>Nothing</b><span class="muted">Only speakers and volumes</span></span>
          ${this.source ? nothing : html`<span class="tick">${icon("check")}</span>`}
        </button></li>
        ${[...saved, ...all].map((m) => this.sourceRow(m))}</ul>
      ${this.loadFailed ? html`<p class="note muted">Couldn't load your favourites and playlists.</p>`
        : this.loaded && !all.length ? html`<p class="note muted" data-empty>Save favourites or playlists in Sonos to play them from a scene.</p>` : nothing}`;
  }

  render() {
    const editing = !!this.scene;
    const speakers = [...this.speakers].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const repeatLabel = this.repeat === "off" ? "Repeat off" : this.repeat === "all" ? "Repeat all" : "Repeat one";
    const sleepChoices = this.sleepMin !== null && !SLEEP_PRESETS.includes(this.sleepMin)
      ? [...SLEEP_PRESETS, this.sleepMin].sort((a, b) => a - b) : SLEEP_PRESETS;
    return html`<div class="sheet" ?open=${this.open} ?inert=${!this.open}>
      <div class="scrim" @click=${this.close}></div>
      <div class="panel glass" role="dialog" aria-modal="true" aria-label=${editing ? "Edit scene" : "New scene"}
        @keydown=${(e: KeyboardEvent) => e.key === "Escape" && this.close()}>
        <div class="grip"></div>
        <div class="head">
          <button class="cancel" @click=${this.close}>Cancel</button>
          <h2>${editing ? "Edit scene" : "New scene"}</h2>
          <button class="save" data-save ?disabled=${!this.draft() || this.busy} @click=${() => this.save()}>Save</button>
        </div>
        <div class="body">
          <input class="name" name="name" type="text" placeholder="Scene name" aria-label="Scene name" autocomplete="off"
            enterkeyhint="done" .value=${this.name} @input=${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }} />
          <h3>Speakers</h3>
          ${speakers.length > 3 ? html`<button class="toggle" data-all
            @click=${() => speakers.filter((r) => !this.picks.some((p) => p.speaker_id === r.id)).forEach((r) => this.toggle(r, true))}>Select all</button>` : nothing}
          <ul>${speakers.map((r) => this.speakerRow(r))}
            ${this.missing.map(() => html`<li class="missing" data-missing><span class="n">Missing speaker</span>
              <span class="s muted">Removed when you save</span></li>`)}</ul>
          ${this.sources()}
          <h3>Extras</h3>
          <label class="field">Crossfade
            <select class="pick" data-crossfade @change=${(e: Event) => {
              const v = (e.target as HTMLSelectElement).value; this.crossfade = v === "on" ? true : v === "off" ? false : null; }}>
              <option value="leave" .selected=${this.crossfade === null}>Leave as is</option>
              <option value="on" .selected=${this.crossfade === true}>On</option>
              <option value="off" .selected=${this.crossfade === false}>Off</option></select></label>
          <label class="field">Sleep timer
            <select class="pick" data-sleep @change=${(e: Event) => {
              const v = (e.target as HTMLSelectElement).value; this.sleepMin = v === "" ? null : Number(v); }}>
              <option value="">Leave as is</option>
              ${sleepChoices.map((m) => html`<option value=${m}>${m} min</option>`)}</select></label>
          <h3>Play mode</h3>
          <div class="mode">
            <button class="toggle" data-shuffle aria-pressed=${this.shuffle ? "true" : "false"}
              @click=${() => { this.shuffle = !this.shuffle; }}>${icon("shuffle")}Shuffle</button>
            <button class="toggle" data-repeat aria-pressed=${this.repeat !== "off" ? "true" : "false"} aria-label=${repeatLabel}
              @click=${() => { this.repeat = NEXT_REPEAT[this.repeat]; }}>${icon(this.repeat === "one" ? "repeatOne" : "repeat")}${repeatLabel}</button>
          </div>
          ${this.error ? html`<p class="err" role="alert">${this.error}</p>` : nothing}
          ${editing ? html`<div class="danger">
            ${this.confirming ? html`<button class="keep" @click=${() => { this.confirming = false; }}>Keep</button>` : nothing}
            <button class="del" ?data-confirm=${this.confirming} data-delete ?disabled=${this.busy}
              @click=${() => this.askDelete()}>${this.confirming ? "Delete scene?" : "Delete scene"}</button>
          </div>` : nothing}
        </div>
      </div>
    </div>`;
  }
}
