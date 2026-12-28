import { html, nothing, render, type TemplateResult } from "lit";
import type { Group, HouseholdState } from "@roomencore/client";
import themeCss from "../theme.css?inline";
import "../views/toast";
import "../views/speaker-switcher";
import { icon } from "../icons";
import { acquireSession, type CardSession } from "./card-session";
import type { HassLike } from "./ha-transport";
import { pickPill, pillSpeakers, watchPill } from "./pill-store";
import { lookupSpeakerId, pickGroup, type CardConfig } from "./resolve-group";

export type { CardConfig };

/** The app's tokens scoped to the card, with explicit dark and light blocks keyed on the `dark` attribute (HA's theme),
 *  not on the OS. No full height and no forced page background: the card sits inside a dashboard. */
const STYLES = `${themeCss.replaceAll(":root", ":host").replace(/@media \(prefers-color-scheme: light\) \{[\s\S]*?\n\}\n/, "").replace(/html, body \{[^}]*\}/, "")}
:host { display: block; position: relative; --font: -apple-system, "SF Pro Text", system-ui, sans-serif; font-family: var(--font); color: var(--fg); }
:host([dark]) {
  color-scheme: dark;
  --bg: #0A1117; --shadow-art: 0 30px 60px -14px rgb(0 0 0 / .6);
  --shadow-glass: inset 0 .5px 0 var(--glass-edge), 0 12px 28px -14px rgb(0 0 0 / .55);
  --fg: #EEF3F7; --fg-2: rgb(238 243 247 / .68); --track: rgb(238 243 247 / .16);
  --glass: rgb(18 28 37 / .72); --glass-edge: rgb(255 255 255 / .2); --danger: #EA8476; --scrim: rgb(0 0 0 / .45); --amb-img: brightness(.32);
}
:host(:not([dark])) {
  color-scheme: light;
  --bg: #EEF1F4; --shadow-art: 0 24px 48px -16px rgb(15 26 34 / .35);
  --shadow-glass: inset 0 .5px 0 var(--glass-edge), 0 1px 2px rgb(15 26 34 / .06), 0 10px 24px -12px rgb(15 26 34 / .18);
  --fg: #0F1A22; --fg-2: rgb(15 26 34 / .74); --track: rgb(15 26 34 / .14);
  --glass: rgb(255 255 255 / .72); --glass-edge: rgb(255 255 255 / .9); --danger: #9E382D; --scrim: rgb(15 26 34 / .25); --amb-img: contrast(.35) brightness(1.55); --amb-glow: .5;
}
.note { padding: var(--s4); color: var(--fg-2); font-size: 15px; }
.pick-speaker { display: inline-flex; align-items: center; gap: 6px; height: 44px; margin: var(--s1) var(--s2); padding: 0 var(--s4); border: 0;
  border-radius: 999px; font: inherit; font-size: 13px; color: var(--fg); background: var(--glass); box-shadow: var(--shadow-glass); cursor: pointer; }
.pick-speaker svg { width: 16px; height: 16px; }
.retry { min-height: 44px; margin-left: var(--s2); padding: 0 var(--s4); border: 0; border-radius: 999px; font: inherit; font-size: 13px;
  color: var(--bg); background: var(--fg); cursor: pointer; }
.retry:focus-visible, .pick-speaker:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
re-toast { position: absolute; bottom: var(--s2); }
`;

const UNHANDLED = ["link-service", "playlist-add", "group", "more"];
const WAIT = html`<div class="note">Connecting to RoomEncore…</div>`;

/** Shared plumbing for the small cards: one shared session, resolving which group to show, theme, and toasts. */
export abstract class RoomEncoreCardBase extends HTMLElement {
  protected session: CardSession | null = null;
  protected config: CardConfig = {};
  protected group: Group | null = null;
  protected state: HouseholdState | null = null;
  private current: HassLike | null = null;
  /** The speaker picked on the card (not the group, whose id changes on regrouping); in memory only. */
  private chosen: string | null = null;
  private choosing = false;
  private unwatchPill: (() => void) | null = null;
  private label: string | null = null;
  private speakerIds = new Map<string, string | null>();
  private lookupGen = 0;
  private lookingUp = false;
  private pending = true;
  private connection: unknown = null;
  private unlisten: Array<() => void> = [];
  private toastText = "";
  private toastSeq = 0;
  private body: HTMLElement;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    this.body = document.createElement("div");
    root.append(style, this.body);
    this.addEventListener("toast", (e) => this.toast(String((e as CustomEvent).detail ?? "")));
    for (const name of UNHANDLED) {
      this.addEventListener(name, (e) => { e.stopPropagation(); this.toast("Open RoomEncore to do that"); });
    }
  }

  static getStubConfig(hass: HassLike): CardConfig {
    const e = Object.values(hass.entities ?? {}).find((x) => x.platform === "roomencore" && x.entity_id.startsWith("media_player."));
    return e ? { entity: e.entity_id } : {};
  }

  setConfig(config: CardConfig) {
    if (!config || typeof config !== "object") throw new Error("Invalid configuration");
    if (config.entity !== undefined && (typeof config.entity !== "string" || !config.entity.startsWith("media_player."))) {
      throw new Error("entity must be a media_player entity");
    }
    if (config.entry_id !== undefined && (typeof config.entry_id !== "string" || !config.entry_id)) {
      throw new Error("entry_id must be a non-empty string");
    }
    if (config.pill !== undefined && (typeof config.pill !== "string" || !config.pill)) {
      throw new Error("pill must be a non-empty string");
    }
    const entryChanged = this.session !== null && this.config.entry_id !== config.entry_id;
    this.config = { ...config };
    this.chosen = null;
    this.choosing = false;
    this.lookupGen++;
    this.lookingUp = false;
    if (entryChanged) this.stop();
    this.bindPill();
    this.start();
    this.refresh();
  }

  set hass(hass: HassLike) {
    this.current = hass;
    this.toggleAttribute("dark", hass.themes?.darkMode === true);
    if (this.session && hass.connection !== this.connection) this.stop(); // a new HA connection: subscribe again
    if (this.session) { this.session.setHass(hass); this.refresh(); } else this.start();
  }

  get hass(): HassLike | null { return this.current; }

  connectedCallback() {
    this.bindPill();
    this.start();
  }

  disconnectedCallback() {
    this.unwatchPill?.();
    this.unwatchPill = null;
    this.stop();
  }

  /** The named pill this card shares its pick with, if any. */
  protected get pillName(): string | undefined { return this.config.pill as string | undefined; }

  /** Whether the card draws its own speaker button: a linked card leaves that to the pill card. */
  protected get hasButton(): boolean { return !this.pillName && this.config.show_selector !== false; }

  private bindPill() {
    this.unwatchPill?.();
    this.unwatchPill = this.pillName && this.isConnected ? watchPill(this.pillName, () => this.refresh()) : null;
  }

  /** The picked speaker (the card's own pick, or its pill's), while it exists. */
  protected get pickedSpeaker(): string | null {
    const ids = this.pillName ? pillSpeakers(this.pillName) : [this.chosen];
    return ids.find((id): id is string => !!id && !!this.state?.speakers[id]) ?? null;
  }

  /** Switch the card (and its pill) to this speaker's group, as picking it from the speaker button does. */
  protected follow(speakerId: string) {
    if (this.pillName) pickPill(this.pillName, speakerId);
    else this.chosen = speakerId;
    this.refresh();
  }

  /** Called with the speaker the card's own settings point at, whatever is picked. */
  protected onOwnSpeaker(_speakerId: string) {}

  /** The speaker this card is about: the picked one, else the entity's speaker, else the named speaker, else the shown group's coordinator. */
  protected get speakerId(): string | null {
    return this.pickedSpeaker ?? this.ownSpeaker(this.group);
  }

  private ownSpeaker(group: Group | null): string | null {
    const { entity, speaker } = this.config;
    const looked = entity ? this.speakerIds.get(entity) : null;
    if (looked) return looked;
    const byName = speaker && this.state ? Object.values(this.state.speakers).find((r) => r.name.toLowerCase() === speaker.trim().toLowerCase()) : null;
    return byName?.id ?? group?.coordinator_id ?? null;
  }

  protected abstract renderBody(): TemplateResult;
  protected onGroupChange(_prev: Group | null): void {}

  protected toast(text: string) {
    this.toastText = text;
    this.toastSeq++;
    this.paint();
  }

  private start() {
    if (this.session || !this.current || !this.isConnected) return;
    this.connection = this.current.connection;
    const session = this.session = acquireSession(this.current, this.config.entry_id);
    this.unlisten = [session.store.subscribe((e) => { if (e.type === "change") this.refresh(); }), session.onChange(() => this.paint())];
    this.refresh(); // the store may already hold data
  }

  private stop() {
    this.unlisten.forEach((f) => f());
    this.unlisten = [];
    this.session?.release();
    this.session = null;
    this.lookupGen++;
    this.lookingUp = false;
  }

  /** Resolve the entity's speaker id once (guarded against stale answers), then pick the group synchronously. */
  private refresh() {
    const entity = this.config.entity;
    if (entity && this.current && !this.speakerIds.has(entity) && !this.lookingUp) {
      const gen = this.lookupGen;
      this.lookingUp = true;
      void lookupSpeakerId(this.current, entity, this.speakerIds).then((id) => {
        if (gen !== this.lookupGen) return;
        this.lookingUp = false;
        this.speakerIds.set(entity, id);
        this.refresh();
      });
    }
    this.state = this.session?.store.state ?? null;
    const prev = this.group;
    this.pending = !this.state || (!!entity && !this.speakerIds.has(entity));
    const own = this.pending ? { group: null, label: null }
      : pickGroup(this.state!, this.current, this.config, entity ? this.speakerIds.get(entity) ?? null : null);
    const start = this.pending ? null : this.ownSpeaker(own.group);
    if (start) this.onOwnSpeaker(start);
    const picked = this.pickedSpeaker ? this.state!.groups[this.state!.speakers[this.pickedSpeaker]!.group_id] : undefined;
    const r = picked ? { group: picked, label: null } : own;
    this.group = r.group;
    this.label = r.label;
    if (this.group?.id !== prev?.id) this.onGroupChange(prev);
    this.paint();
  }

  /** The pill naming the shown group, and the speakers sheet it opens to switch what the card controls. */
  private selector() {
    const groups = Object.values(this.state?.groups ?? {}).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!this.hasButton || this.session?.refused || this.pending || !groups.length) return nothing;
    const choose = (open: boolean) => { this.choosing = open; this.paint(); };
    return html`<button class="pick-speaker" aria-label="Choose speaker" @click=${() => choose(true)}>${this.group?.name ?? "Choose speaker"}${icon("chevronDown")}</button>
      <re-speaker-switcher .noGroup=${true} .open=${this.choosing} .groups=${groups} .selected=${this.group?.id ?? null}
        @close=${(e: Event) => { e.stopPropagation(); choose(false); }}
        @select=${(e: CustomEvent<string>) => {
          e.stopPropagation();
          this.choosing = false;
          const id = this.state?.groups[e.detail]?.coordinator_id;
          if (id) this.follow(id);
          else this.refresh();
        }}></re-speaker-switcher>`;
  }

  protected paint() {
    let content: TemplateResult;
    if (this.session?.refused) content = html`<div class="note">RoomEncore refused the connection. Check the integration.</div>`;
    else if (this.pending) content = WAIT;
    else if (!this.group && this.label) content = html`<div class="note">Speaker not found: ${this.label}</div>`;
    else if (!this.group) content = html`<div class="note">No speakers yet</div>`;
    else content = this.renderBody();
    render(html`${this.selector()}${content}<re-toast .message=${this.toastText} .seq=${this.toastSeq}></re-toast>`, this.body);
  }
}

/** Define the element (once) and list it in the card picker (once). */
export function registerCard(type: string, ctor: CustomElementConstructor, name: string, description: string) {
  if (!customElements.get(type)) customElements.define(type, ctor);
  const w = window as unknown as { customCards?: Array<Record<string, unknown>> };
  w.customCards ??= [];
  if (!w.customCards.some((c) => c.type === type)) w.customCards.push({ type, name, description, preview: true });
}
