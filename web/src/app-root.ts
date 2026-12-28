import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ApiClient, HouseholdStore, StateSocket, claimPairing } from "@roomencore/client";
import { TOKEN_KEY, pairError, readPairCode, readToken } from "./pairing";
import { icon } from "./icons";
import { shared } from "./shared";
import { Actions } from "./actions";
import { setScrollLock } from "./scroll-lock";
import { connState, statusCorner } from "./views/status-corner";
import "./views/pairing-view";
import "./views/home-view";
import "./views/house-home";
import "./views/mini-player";
import "./views/now-playing";
import "./views/speaker-switcher";
import "./views/group-sheet";
import "./views/queue-view";
import "./views/search-view";
import "./views/search-page";
import "./views/toast";
import "./views/discover-view";
import "./views/system-view";
import "./views/install-hint";
import "./views/album-view";
import "./views/music-detail-view";
import { needsRelink } from "./error-text";
import { hasArtistPage } from "./views/artist-view";
import { repeat } from "lit/directives/repeat.js";
import "./views/library-view";
import "./views/playlist-view";
import "./views/services-sheet";
import "./views/accounts-view";
import "./views/add-service-sheet";
import "./views/item-menu";
import "./views/playlist-sheet";
import "./views/scene-editor";
import "./views/settings-panel";
import "./views/automations-view";
import "./views/automation-editor";
import "./views/party-sheet";
import "./views/pair-phone-sheet";
import "./views/https-sheet";
import type { PartySheet } from "./views/party-sheet";
import "./party/guest-page";
import "./views/spotify-callback";
import type { AutomationsView } from "./views/automations-view";
import type { SettingsPanel } from "./views/settings-panel";
import { musicChoices, playlistChoices, playlistRef, type MenuChoice } from "./views/item-menu";
import "./views/playlist-manage-sheet";
import { deleteMessage, type PlaylistManageSheet } from "./views/playlist-manage-sheet";
import { forgetPlaylist } from "./recent-playlists";
import { songRef, type ViewLinks } from "./song-ref";
import type { PlaylistSource } from "./views/playlist-sheet";
import type { Automation, AutomationDraft, Group, MediaItem, MusicItem, MusicProvider, Scene, Shelf } from "@roomencore/client";
import { artSrc, setArtToken } from "./art";
import { QueueModel } from "./queue-model";
import { dockClearance, watchHeight } from "./measure";
import { hiddenOnHome, ListFull, pinChoices, RADIO, setPinned, type PinChoice, type Pins } from "./pins";
import { SearchModel } from "./search-model";
import { hasQueuePref, loadAppearance, saveAppearance, type Appearance, type Background, type Side } from "./appearance";
import { spareItems } from "./spare-items";
import "./views/spare-column";
import { screenSegments, watchLayout, type Layout, type Rail } from "./device-layout";
import { layoutStyles } from "./layout-styles";
import { hingeStyles } from "./hinge-styles";
import { destinations, titleOf, type SheetName, type Tab } from "./destinations";

const OFFLINE_DELAY_MS = 2000;

type Pushed = { kind: "album" | "playlist"; item: MediaItem } | { kind: "music" | "artist"; item: MusicItem };

/** The Spotify album page behind a Sonos favourite. */
const albumOf = (it: MediaItem | MusicItem, ref: string): MusicItem => ({
  ref, kind: "album", title: it.title, subtitle: it.subtitle, art_url: it.art_url,
  playable: true, browsable: true, editable: false, provider: "spotify",
});

type StoreLike = Pick<HouseholdStore, "subscribe" | "stop" | "start" | "status" | "state" | "selectedGroupId" | "select">;

/** Pairing until a token works, then the shell: speaker pill, content, mini player slot, bottom tabs. */
@customElement("re-app")
export class AppRoot extends LitElement {
  static styles = [shared, css`
    :host { display: block; min-height: 100dvh; position: relative; isolation: isolate; }
    :host([view-only]) { --folder-more: none; }
    /* The web app (not the HA card): the host is the scroller, so the document never moves under the fixed dock and rail. */
    :host([app-scroll]) { height: 100dvh; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
    :host([data-re-lock]) { overflow: hidden; }
    /* The blur fades a layer's own edge into transparency (about 3 sigma), so the layer overshoots the viewport by more than that. */
    .ambient { position: fixed; inset: -160px; z-index: -1; filter: blur(50px) saturate(1.3);
      background: radial-gradient(70% 45% at 30% 15%, rgb(var(--art) / var(--amb-glow, .7)) 0%, rgb(var(--art) / .35) 55%, transparent 100%);
      transition: background var(--t-art) var(--ease-out); }
    header { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; justify-content: space-between;
      padding: calc(var(--sa-t) + var(--s2)) calc(var(--sa-r) + var(--s4)) var(--s2) calc(var(--sa-l) + var(--s4)); }
    /* 44px, the minimum for a thumb (and what the other buttons already are); the glass pill inside stays slim through its padding. */
    .gear { width: 44px; min-height: 44px; border-radius: 999px; --icon: 20px; }
    .pill { min-height: 44px; padding: 0 var(--s4); border-radius: 999px; font-size: 15px; --icon: 16px; }
    .stage { transform-origin: 50% 0; transition: transform var(--t-sheet-out) var(--ease-in), opacity var(--t-sheet-out) var(--ease-in); }
    .stage[data-back] { transform: scale(.94); opacity: .55; transition-duration: var(--t-sheet); transition-timing-function: var(--ease-out); }
    .dock { transition: opacity var(--t-sheet-out) var(--ease-in); }
    /* The floating dock reads over any content: its glass is denser than a sheet's, so a busy cover or text scrolling beneath never competes with the tabs. */
    .dock .glass { background: color-mix(in srgb, var(--glass) 62%, var(--bg)); }
    /* Content scrolling under the floating dock or the sticky header softens instead of colliding with it: a blur that fades out away from the edge, no tint, so the page keeps one colour. */
    .dock::before, :host(:not([house])) header::before { content: ""; position: absolute; z-index: -1; pointer-events: none;
      -webkit-backdrop-filter: var(--scrim-blur, blur(12px)); backdrop-filter: var(--scrim-blur, blur(12px)); }
    .dock::before { inset: calc(-1 * var(--s6)) -100vw calc(-1 * (var(--sa-b) + var(--s2))) -100vw;
      -webkit-mask-image: linear-gradient(to top, #000 55%, transparent); mask-image: linear-gradient(to top, #000 55%, transparent); }
    :host(:not([house])) header::before { inset: 0 0 calc(-1 * var(--s5)) 0;
      -webkit-mask-image: linear-gradient(to bottom, #000 55%, transparent); mask-image: linear-gradient(to bottom, #000 55%, transparent); }
    .dock[data-back] { opacity: 0; transition: opacity var(--t-sheet) var(--ease-out); }
    @media (prefers-reduced-motion: reduce) { .stage[data-back] { transform: none; } }
    /* A pushed page shares the tab's backdrop (the same ambient shows through) instead of painting its own flat colour; the tab it covers is hidden so nothing bleeds through. */
    /* Only the top pushed layer paints: they are all see-through, so the ones below would bleed into it. */
    .stage[data-covered], .push[data-covered] { visibility: hidden; }
    .push { position: fixed; inset: 0; z-index: 12; overflow-y: auto; overscroll-behavior: contain; background: transparent;
      padding: calc(var(--sa-t) + var(--s2)) calc(var(--sa-r) + var(--s4)) calc(var(--dock-h, 0px) + 16px) calc(var(--sa-l) + var(--s4));
      animation: push-in var(--t-sheet) var(--ease-out); }
    @keyframes push-in { from { opacity: 0; transform: translateX(32px); } }
    @media (prefers-reduced-motion: reduce) { @keyframes push-in { from { opacity: 0; } } }
    .ambient img { width: 100%; height: 100%; object-fit: cover; opacity: .5; filter: var(--amb-img); }
    /* Focused by script so keys scroll the app; that is not something to point at. */
    main:focus, main:focus-visible { outline: none; }
    main { padding: 0 calc(var(--sa-r) + var(--s4)) calc(var(--dock-h, 0px) + 16px) calc(var(--sa-l) + var(--s4)); }
    h1 { font-size: 34px; font-weight: 700; letter-spacing: -.02em; line-height: 1.15; margin: var(--s1) 0 var(--s4); }
    .dock { position: fixed; left: calc(var(--sa-l) + var(--s2)); right: calc(var(--sa-r) + var(--s2)); bottom: calc(var(--sa-b) + var(--s2));
      z-index: 20; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s2); }
    nav { display: flex; justify-content: space-around; padding: var(--s1) 0; border-radius: 18px; }
    nav button { flex-direction: column; gap: 2px; font-size: 11px; color: var(--fg-2); min-width: 64px; }
    nav button[aria-current="page"] { color: var(--fg); }
    .corner { display: inline-flex; align-items: center; gap: var(--s2); min-width: 0; flex: 0 1 auto; }
    .pill > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .corner .pill { min-width: 0; }
    .conn { flex: none; margin-right: var(--s2); }
    .conn { display: inline-flex; align-items: center; gap: var(--s2); font-size: 13px; color: var(--fg-2); }
    .conn .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--warn, currentColor); }
    .note { margin: 0; padding: var(--s5) var(--s4); color: var(--fg-2); }
    /* House mode (the Home Assistant card in the House dashboard's style): an unblurred glow instead of the blurred art,
       round rail buttons, and only opacity/transform transitions (iPad 6). */
    /* No live blur anywhere in House mode: sheets and panels get a near-opaque fill (inherits into every view). */
    :host([house]) { --scrim-blur: none; --blur: none; --glass: rgb(22 28 38 / .97); }
    :host([house]) .ambient, :host([backdrop="plain"]) .ambient { inset: 0; filter: none; transition: none;
      background: radial-gradient(60% 55% at 22% 18%, rgb(var(--art) / .5) 0%, rgb(var(--art) / .14) 55%, transparent 100%); }
    :host([house]) .ambient img, :host([backdrop="plain"]) .ambient img { display: none; }
    :host([house]) main { padding-top: var(--s3); }
    :host([house]) .push { scrollbar-width: none; }
    :host([house]) .push::-webkit-scrollbar { display: none; }
    :host([house]) header { position: static; padding-top: calc(var(--sa-t) + 12px);
      flex-wrap: wrap; justify-content: flex-start; column-gap: 16px; row-gap: 8px; }
    /* No blur to soften what scrolls under the tabs here, so it fades into the page colour instead. */
    :host([house]) .dock::before { -webkit-mask-image: none; mask-image: none; background: linear-gradient(to top, var(--bg) 65%, transparent); }
    /* The tab heading sits in the header row after the group pill, and wraps under it when the row runs out (decision 117). */
    :host([house]) .gear { margin-left: auto; }
    :host([house]) header h1 { min-width: 0; margin: 0; font-size: clamp(28px, 1.6cqi + 18px, 40px); }
    /* Pushed pages start below the header row, so Back never shares the pill's slot. */
    :host([house]) .push { padding-top: var(--head-h, calc(var(--sa-t) + 64px)); }
    :host([house]) .dock { left: 0; right: 0; bottom: 0;
      padding: var(--s2) calc(var(--sa-r) + var(--s2)) calc(var(--sa-b) + var(--s2)) calc(var(--sa-l) + var(--s2)); }
    :host([house]) nav { background: none; box-shadow: none; gap: var(--s2); }
    :host([house]) nav button { gap: 6px; font-size: 11px; font-weight: 600; min-width: 62px; }
    :host([house]) nav button i { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%;
      background: rgb(255 255 255 / .1); --icon: 22px; }
    :host([house]) nav button[aria-current="page"] i { background: var(--fg); color: var(--bg); }
    /* The House dashboard's own metrics: pills 38px high in 15px semibold on a dark wash, the rail 30px from the
       right edge centred vertically (62px circles, 13px labels, 16px apart), text 48px from the left. */
    :host([house]) .pill { min-height: 38px; gap: 8px; padding: 0 15px; font-size: 15px; font-weight: 600; --icon: 18px;
      background: rgb(0 0 0 / .35); box-shadow: none; }
    /* Phone or wide by the width the panel gets (its host is the container), not the screen's (decision 117).
       Landscape iPhones land here too: the notch side adds its inset (0 on the iPad). */
    @container (min-width: 700px) {
      :host([house]) header { padding: calc(var(--sa-t) + 22px) calc(var(--sa-r) + 124px) 0 calc(var(--sa-l) + clamp(20px, 4cqi, 48px)); }
      :host([house]) main { padding: 24px calc(var(--sa-r) + 124px) calc(var(--dock-h, 0px) + 16px) calc(var(--sa-l) + clamp(20px, 4cqi, 48px)); }
      /* Album and playlist pages keep clear of the rail, like main. */
      :host([house]) .push { padding: calc(var(--sa-t) + 22px) calc(var(--sa-r) + 124px) calc(var(--dock-h, 0px) + 16px) calc(var(--sa-l) + clamp(20px, 4cqi, 48px)); }
      :host([house]) .dock { left: calc(var(--sa-l) + clamp(20px, 4cqi, 48px)); right: calc(var(--sa-r) + 124px); bottom: calc(var(--sa-b) + 16px); padding: 0; background: none; }
      :host([house]) nav { position: fixed; right: calc(var(--sa-r) + 30px); top: 50%; transform: translateY(-50%); flex-direction: column; gap: 16px; padding: 0; }
      :host([house]) nav button { font-size: 13px; }
      :host([house]) nav button i { width: 62px; height: 62px; --icon: 26px; }
      :host([house]) .dock::before { display: none; }
    }
  `, layoutStyles, hingeStyles];

  /** False hides scene New/Edit (Task 7: non-admin Home Assistant users). */
  @property({ type: Boolean }) canEdit = true;
  /** Inside the Home Assistant card: the card attaches the store, so no token, pairing or local storage of it. */
  @property({ type: Boolean }) embedded = false;
  /** The House dashboard's look: stage view on the first tab ("Playing"), round rail, glow. Set by the HA card. */
  @property({ type: Boolean, reflect: true }) house = false;
  /** The per-device Background setting; null (no attribute) in House mode, which ignores it. */
  @property({ reflect: true }) backdrop: Background | null = null;
  /** The device class, measured from the app's own size (decision 128). Split and wide show two panes outside House mode. */
  @property({ reflect: true }) layout: Layout = "phone";
  /** The tabs live in the system's side column (iPhone Duo); null in House mode and on wide, which has its own side menu. */
  @property({ reflect: true }) rail: Rail = null;
  private stopLayout: (() => void) | null = null;
  /** The wide layout has speaker for the third column (1280px or more). */
  @state() private spare = false;
  /** Providers with `links`: their songs offer View album, View artist and Start Radio. */
  @state() private links: string[] = [];
  @state() private providerList: MusicProvider[] = [];
  /** The pinned lists behind the Radio and service sections. */
  @state() private pins: Pins = {};
  @state() private queueOpen = false;
  @state() private side: Side = "favourites";
  @state() private favs: MediaItem[] = [];
  private favsState: "idle" | "loading" | "done" | "failed" = "idle";
  /** A speaker name (lower case) whose group to show once the state has it. */
  private pendingSpeaker: string | null = null;
  @state() private store: StoreLike | null = null;
  @state() private tab: Tab = "home";
  @state() private offline = false;
  @state() private paired = false;
  @state() private refused = false;
  /** Why a `#pair=` code from the URL didn't work, for the pairing view. */
  @state() private pairNote = "";
  @state() private sheet: SheetName = "none";
  /** The queue was opened from the player, so closing it goes back there. */
  private queueBack = false;
  /** The automation being edited (null: a new one). Kept while the editor animates out. */
  @state() private automation: Automation | null = null;
  /** A template prefilling the editor for a new automation. */
  @state() private template: AutomationDraft | null = null;
  @state() private automationOpen = false;
  @state() private queueRev = 0;
  @state() private searchRev = 0;
  /** The full-screen Search page is open over the current tab. */
  @state() private searching = false;
  @state() private libraryRev = 0;
  @state() private toast = { text: "", seq: 0 };
  /** Detail views pushed over the current tab, the shown one last; Back drops it. All stay mounted, as does the tab
   *  underneath, so Back finds each as it was. Replaced, never mutated. */
  @state() private pages: Pushed[] = [];
  /** The ⋯ menu and the playlist sheet float above everything, pushed layers and other sheets included. Their content stays
   *  while they animate out, so only the `Open` flags flip on close. */
  @state() private menu: { heading: string; choices: MenuChoice[]; item?: MediaItem | MusicItem; source: PlaylistSource; service?: string } | null = null;
  @state() private menuOpen = false;
  @state() private adding: PlaylistSource | null = null;
  @state() private addOpen = false;
  /** What the manage sheet is doing; kept while it animates out. */
  @state() private manage: { mode: PlaylistManageSheet["mode"]; heading: string; value: string; message: string; ref: string } | null = null;
  @state() private manageOpen = false;
  @state() private scenes: Scene[] = [];
  @state() private shelves: Shelf[] = [];
  /** The scene being edited (null: a new one). Kept while the editor animates out. */
  @state() private editing: Scene | null = null;
  @state() private editorOpen = false;
  /** Opened at `/party`: a guest's phone, so no household token and no shell. */
  @state() private guest = false;
  /** Opened at `/spotify-callback`: the Spotify relay sent the browser back, so no token handling. */
  @state() private spotifyCallback = false;
  /** From `/health`; only the web app asks, never the HA card. */
  @state() private httpsUrl: string | null = null;
  /** The System page asks for the HTTPS status again when this changes. */
  @state() private httpsRev = 0;
  private api: ApiClient | null = null;
  private queue: QueueModel | null = null;
  private search: SearchModel | null = null;
  private actions: Actions | null = null;
  private unsubscribe: (() => void) | null = null;
  private offlineTimer: ReturnType<typeof setTimeout> | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener("more", this.onMore);
    this.addEventListener("view-links", this.onViewLinks);
    this.addEventListener("appearance-change", this.onAppearance);
    this.addEventListener("playlist-add", this.onPlaylistAdd);
    this.requestUpdate(); // a reconnect with a layer open must re-lock
    this.addEventListener("side-change", this.onSide);
    this.stopLayout ??= watchLayout(this, (l, sp, rail) => {
      this.layout = l; this.spare = sp; this.rail = this.house || l === "wide" ? null : rail;
    });
    this.backdrop = this.house ? null : loadAppearance().background;
    this.side = loadAppearance().side;
    // A dual-screen phone opened flat has a second screen to fill: show the queue there until the user chooses otherwise.
    this.queueOpen = loadAppearance().queue || (!hasQueuePref() && screenSegments() === 2);
    if (this.embedded) return;
    if (location.pathname.endsWith("/spotify-callback")) { this.spotifyCallback = true; return; }
    if (location.pathname.endsWith("/party")) { this.guest = true; return; }
    const code = readPairCode(location, history);
    if (code) { void this.claimCode(code); return; }
    const token = readToken(location, localStorage, history);
    if (token) this.connect(token);
  }

  /** A pairing QR opened this page: swap the code for the token, saved like a pasted one. */
  private async claimCode(code: string) {
    try {
      const token = await claimPairing(location.origin, code);
      localStorage.setItem(TOKEN_KEY, token);
      this.connect(token);
    } catch (e) {
      this.pairNote = pairError(e);
      const saved = localStorage.getItem(TOKEN_KEY);
      if (saved) this.connect(saved);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.wasLocked) { setScrollLock(false, this); this.wasLocked = false; }
    this.removeEventListener("more", this.onMore);
    this.removeEventListener("view-links", this.onViewLinks);
    this.removeEventListener("appearance-change", this.onAppearance);
    this.removeEventListener("side-change", this.onSide);
    this.removeEventListener("playlist-add", this.onPlaylistAdd);
    this.stopDock?.(); this.stopHead?.(); this.stopLayout?.();
    this.stopDock = this.stopHead = this.stopLayout = null;
    this.dockEl = this.headEl = null;
    this.detach();
  }

  /** Build the real client for this origin and attach it. */
  connect(token: string) {
    const api = new ApiClient(location.origin, token);
    setArtToken(token);
    const wsUrl = `${location.origin.replace(/^http/, "ws")}/api/v1/ws`;
    const store = new HouseholdStore(api, (onMessage, onStatus) => new StateSocket(wsUrl, token, { onMessage, onStatus }));
    this.attach(store, new Actions(store, api, (text) => this.say(text)), api);
    void store.start();
    this.loadHealth();
  }

  /** The Home page's HTTPS link. Never asked in the HA card. */
  private loadHealth() {
    if (this.embedded) return;
    const api = this.api;
    if (api) Promise.resolve().then(() => api.health()).then((h) => { this.httpsUrl = h.https_url ?? null; }, () => {});
  }

  /** Attach a store (tests pass a fake). */
  attach(store: StoreLike, actions: Actions | null = null, api: ApiClient | null = null) {
    this.detach();
    this.store = store;
    this.actions = actions;
    this.api = api;
    this.paired = true;
    this.refused = false;
    let status = store.status;
    this.unsubscribe = store.subscribe((e) => {
      if (e.type === "auth_required") return this.unpair();
      if (e.type === "change") {
        if (store.status === "open" && status !== "open") {
          this.loadProviders(); // a missed or failed answer
          this.loadHealth(); // a restarted server may have another certificate
          this.httpsRev++;
        }
        status = store.status;
        this.onStatus();
        this.applySpeaker();
        const g = this.queue && store.state?.groups[this.queue.groupId];
        this.queue?.sync(g?.queue_version);
      }
      if (e.type === "error") { // enqueue failures arrive as WS error messages
        const m = e.error as { type?: string; detail?: string; error?: string };
        if (m?.type === "error") this.say(m.detail || m.error || "Something went wrong");
      }
      if (e.type === "queue_changed") this.queue?.onQueueChanged(e.group_id, e.queue_version);
      if (e.type === "scenes_changed") void this.loadScenes();
      if (e.type === "automations_changed") void this.child<AutomationsView>("re-automations")?.refresh();
      if (e.type === "settings_changed") {
        void this.child<SettingsPanel>("re-settings")?.refresh();
        void this.child<AutomationsView>("re-automations")?.refresh();
        void this.loadShelves(); // the Home layout is a setting
        void this.loadPins();
        this.httpsRev++; // so is the public address
        this.loadHealth();
      }
      if (e.type === "automation_ran" && !e.ok) this.say(`${e.name}: ${e.error ?? "failed"}`);
      if (e.type === "notice" && e.code === "spotify_fallback") this.say("Spotify isn't reachable directly; playing through Sonos");
      if (e.type === "music_accounts_changed") this.accountsChanged();
      if (e.type === "playlist_changed") this.libraryRev++;
      if (e.type === "party_changed") void this.child<PartySheet>("re-party-sheet")?.refresh();
      this.requestUpdate();
    });
    this.onStatus();
    this.applySpeaker();
    void this.loadScenes();
    void this.loadShelves();
    void this.loadPins();
    this.links = [];
    this.loadProviders();
  }

  /** Show the group that holds the named speaker (any case), back on the first tab with nothing open over it. Works before
   *  the state arrives: the name waits for it. Unknown names change nothing. */
  showSpeaker(name: string) {
    this.pendingSpeaker = name.trim().toLowerCase();
    this.tab = "home";
    this.pages = [];
    this.searching = false;
    this.sheet = "none";
    this.applySpeaker();
  }

  /** Open Search as a full-screen page over the current tab. */
  openSearch() {
    this.pages = [];
    this.searching = true;
  }

  /** `below` is the stack an opened page goes on: empty from a tab or Search, the open pages from a page. */
  private onOpen = (e: CustomEvent<MediaItem | MusicItem>, below: Pushed[] = []) => {
    const item = e.detail;
    if (item.album_ref) return this.push({ kind: "music", item: albumOf(item, item.album_ref) }, below);
    if (!("ref" in item)) return this.push({ kind: item.kind === "playlist" && item.service === "Sonos" ? "playlist" : "album", item }, below);
    if (item.kind === "artist") return void this.openArtist(item, below);
    this.push({ kind: "music", item }, below);
  };

  private push(page: Pushed, below: Pushed[] = []) {
    this.pages = [...below, page];
  }

  private back = () => { this.pages = this.pages.slice(0, -1); };

  /** Asking which page the artist gets takes a moment; if the user has moved on by then, nothing opens. */
  private async openArtist(item: MusicItem, below: Pushed[]) {
    const { pages, searching, tab } = this;
    const page = await hasArtistPage(this.api, item);
    if (this.pages !== pages || this.searching !== searching || this.tab !== tab) return;
    this.push({ kind: page ? "artist" : "music", item }, below);
  }

  private onViewLinks = (e: Event) => {
    const { ref, to } = (e as CustomEvent<ViewLinks>).detail;
    this.songAction(ref, to);
  };

  private songAction(ref: string, to: ViewLinks["to"]) {
    void (to === "radio" ? this.startRadio(ref) : this.viewLinks(ref, to));
  }

  /** True once the user has gone elsewhere (or the app reconnected) since this was called. */
  private watchMove() {
    const { api, pages, searching, tab, sheet } = this;
    return () => this.api !== api || this.pages !== pages || this.searching !== searching || this.tab !== tab || this.sheet !== sheet;
  }

  private uncover() { this.sheet = "none"; this.queueBack = false; this.menuOpen = false; this.addOpen = false; }

  /** Groups with a Start Radio request still waiting for its answer. */
  private radioStarting = new Set<string>();

  /** The player and queue stay open: that's where the radio shows up. */
  private async startRadio(ref: string) {
    const api = this.api, id = this.store?.selectedGroupId;
    if (!api) return;
    if (!id || !this.store?.state?.groups[id]) return this.say("Choose a speaker first");
    if (this.radioStarting.has(id)) return;
    this.radioStarting.add(id);
    const moved = this.watchMove();
    try {
      await api.radio(id, ref);
      this.say("Starting radio");
    } catch (e) {
      // Start Radio shows only for songs of a service with `links`, so "not supported" means this one has none.
      if ((e as { code?: string }).code === "not_supported") return this.say("There's no radio for this song");
      if (!needsRelink(e) || moved()) return this.say("Couldn't start the radio. Try again.");
      this.uncover();
      this.relink();
    } finally {
      this.radioStarting.delete(id);
    }
  }

  /** Open a song's album or artist over whatever is showing. As with openArtist, nothing opens if the user has moved on. */
  private async viewLinks(ref: string, to: Exclude<ViewLinks["to"], "radio">) {
    const api = this.api;
    if (!api) return;
    const { pages } = this;
    const moved = this.watchMove();
    let item: MusicItem | null;
    try {
      item = (await api.links(ref))[to];
    } catch (e) {
      if (moved()) return;
      if (!needsRelink(e)) return this.say("Couldn't load this. Try again.");
      this.uncover();
      this.relink();
      return;
    }
    if (moved()) return;
    if (!item) return this.say(`${ref.startsWith("apple:") ? "Apple Music" : "Spotify"} doesn't name that for this song`);
    this.uncover();
    this.push({ kind: to === "artist" ? "artist" : "music", item }, pages);
  }

  /** Open Music accounts, and ask what the services can still do. */
  private relink() {
    this.sheet = "accounts";
    this.loadProviders();
  }

  private pushedView(p: Pushed, group: Group | null) {
    const toast = (e: CustomEvent<string>) => this.say(e.detail);
    if (p.kind === "artist") {
      return html`<re-artist .api=${this.api} .item=${p.item} .group=${group} .actions=${this.actions} @back=${this.back} @toast=${toast}></re-artist>`;
    }
    if (p.kind === "music") {
      // Only what can be opened from Home: a folder, or an added service's show.
      const c = p.item.browsable ? this.pinChoices(p.item).find((x) => x === "pin" || x === "unpin") : undefined;
      return html`<re-music-detail .pinLabel=${c ? (c === "pin" ? "Add to Home" : "Remove from Home") : null}
        @pin=${() => c && void this.pin(p.item, c)} .api=${this.api} .item=${p.item} .group=${group} .actions=${this.actions}
        @back=${this.back} @toast=${toast} @playlist-changed=${this.onPlaylistChanged}></re-music-detail>`;
    }
    return p.kind === "playlist"
      ? html`<re-playlist .api=${this.api} .item=${p.item} .group=${group} .actions=${this.actions}
        @back=${this.back} @toast=${toast}></re-playlist>`
      : html`<re-album .api=${this.api} .item=${p.item} .group=${group} .actions=${this.actions}
        @back=${this.back} @toast=${toast}></re-album>`;
  }

  /** A music service was linked, unlinked, added or removed: reload everything that lists them. */
  private accountsChanged() {
    this.libraryRev++;
    this.search?.refresh();
    void this.loadShelves();
    this.loadProviders();
  }

  private applySpeaker() {
    const s = this.store?.state;
    if (!this.pendingSpeaker || !s) return;
    const speaker = Object.values(s.speakers).find((r) => r.name.toLowerCase() === this.pendingSpeaker);
    this.pendingSpeaker = null;
    if (speaker && this.store!.selectedGroupId !== speaker.group_id) this.store!.select(speaker.group_id);
  }

  private async loadScenes() {
    if (!this.api) return;
    try { this.scenes = (await this.api.scenes()) ?? []; } catch { /* keep what we have */ }
  }

  private async loadPins() {
    if (!this.api) return;
    try { this.pins = (await this.api.pins()).lists; } catch { /* keep what we have */ }
  }

  private pinChoices(item: MusicItem, providers = this.providerList): PinChoice[] {
    return this.canEdit ? pinChoices(item, providers, this.pins) : [];
  }

  private async pin(item: MusicItem, c: PinChoice) {
    if (!this.api) return;
    const on = c === "pin" || c === "pin_radio";
    const list = c === "pin" || c === "unpin" ? item.provider : RADIO;
    try {
      this.pins = await setPinned(this.api, list, item, on);
    } catch (e) {
      return this.say(e instanceof ListFull ? e.message : "Couldn't save that. Try again.");
    }
    const hidden = on && await this.api.homeLayout().then((l) => hiddenOnHome(l, list), () => false);
    this.say(!on ? "Removed" : hidden ? "Added, but this list is hidden on Home. Show it in Settings › Home" : "Added");
    void this.loadShelves();
  }

  private async loadShelves() {
    if (!this.api) return;
    try { this.shelves = (await this.api.home()) ?? []; } catch { /* no shelves: home shows speakers only */ }
  }

  private playScene(id: string) {
    const s = this.scenes.find((x) => x.id === id);
    if (!this.api || !s) return;
    this.say(`Playing ${s.name}`);
    this.api.playScene(id).catch(() => this.say(`Couldn't play ${s.name}`));
  }

  private editScene(scene: Scene | null) { this.editing = scene; this.editorOpen = true; }

  private detach() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.store?.stop();
    this.store = null;
    this.queue = null;
    this.search?.stop();
    this.search = null;
    this.pages = [];
    this.scenes = [];
    this.editorOpen = false;
    this.clearBanner();
  }

  private unpair() {
    if (this.embedded) {
      this.refused = true;
      this.dispatchEvent(new CustomEvent("refused")); // the card may try again later
    } else localStorage.removeItem(TOKEN_KEY);
    this.detach();
    this.sheet = "none"; this.menuOpen = false; this.addOpen = false; this.automationOpen = false; // nothing reopens after re-pairing
    this.paired = false;
  }

  /** One queue model for the selected group, replaced when the selection changes. */
  private queueFor(id: string | null) {
    if (!this.api || !id) return null;
    if (this.queue?.groupId !== id) this.queue = new QueueModel(this.api, id, () => { this.queueRev++; });
    return this.queue;
  }

  private providersP: Promise<MusicProvider[]> | null = null;

  /** Ask for the provider list again: linking or unlinking changes what a service can do. */
  private loadProviders() {
    this.providersP = null;
    if (this.api) void this.providers(this.api).catch(() => {});
  }

  /** The provider list, asked once; every answer also sets `links`. A failure is forgotten, so the next caller retries. */
  private providers(api: ApiClient): Promise<MusicProvider[]> {
    if (this.providersP) return this.providersP;
    const asked = this.providersP = (async () => api.providers())();
    asked.then(
      (ps) => {
        if (this.providersP !== asked) return;
        this.providerList = ps;
        this.links = ps.filter((p) => p.capabilities.includes("links")).map((p) => p.id);
      },
      () => { if (this.providersP === asked) this.providersP = null; });
    return asked;
  }

  private viewChoices(item: MediaItem | MusicItem): MenuChoice[] {
    return songRef(item, this.links) ? ["album", "artist", "radio"] : [];
  }

  private onSide = (e: Event) => {
    this.side = (e as CustomEvent<Side>).detail;
    saveAppearance({ side: this.side });
  };

  /** Load the favourites once, the first time the column fits; a failure asks again the next time it fits. */
  private loadFavs() {
    if (!this.spare) { if (this.favsState === "failed") this.favsState = "idle"; return; }
    if (!this.api || this.favsState !== "idle") return;
    this.favsState = "loading";
    this.api.favorites().then((f) => { this.favs = f; this.favsState = "done"; }, () => { this.favsState = "failed"; });
  }

  private get spareList() { return spareItems(this.favs, this.side); }

  private onAppearance = (e: Event) => {
    if (!this.house) this.backdrop = (e as CustomEvent<Appearance>).detail.background;
  };

  private onMore = (e: Event) => {
    const it = (e as CustomEvent<MediaItem | MusicItem>).detail;
    if ("ref" in it) return this.onMusicMore(it);
    const item = it;
    const choices: MenuChoice[] = item.queueable ? ["play_now", "next", "end", "playlist"] : ["play_now"]; // a station can't be queued
    this.menu = { heading: item.title, choices: [...choices, ...this.viewChoices(item), ...playlistChoices(item, [])], item, source: item.metadata ? { uri: item.uri, metadata: item.metadata } : { uri: item.uri } };
    this.menuOpen = true;
  };

  /** Save shows only when the item's provider can save, which needs the provider list; fetch it once, lazily. */
  private onMusicMore(item: MusicItem) {
    const choices = (caps: string[], ps?: MusicProvider[]) =>
      [...musicChoices(item, caps), ...this.pinChoices(item, ps), ...this.viewChoices(item), ...playlistChoices(item, caps)];
    const service = (ps: MusicProvider[]) => ps.find((p) => p.id === item.provider)?.name;
    this.menu = { heading: item.title, choices: choices([]), item, source: { ref: item.ref, provider: item.provider }, service: service(this.providerList) };
    this.menuOpen = true;
    if (!this.api) return;
    this.providers(this.api).then((ps) => {
      const caps = ps.find((p) => p.id === item.provider)?.capabilities ?? [];
      if (this.menu?.item === item) this.menu = { ...this.menu, choices: choices(caps, ps), service: service(ps) };
    }, () => {});
  }

  private onPlaylistAdd = (e: Event) => { this.adding = (e as CustomEvent<PlaylistSource>).detail; this.addOpen = true; };

  private onChoose(c: MenuChoice, group: Group | null) {
    const m = this.menu;
    this.menuOpen = false;
    if (!m) return;
    if (c === "playlist") { this.adding = m.source; this.addOpen = true; return; }
    const item = m.item;
    if (c === "rename" || c === "delete") { if (item) this.askManage(c, item); return; }
    if (c === "album" || c === "artist" || c === "radio") {
      const ref = item && songRef(item, this.links);
      if (ref) this.songAction(ref, c);
      return;
    }
    if (c === "pin" || c === "unpin" || c === "pin_radio" || c === "unpin_radio") {
      if (item && "ref" in item) void this.pin(item, c);
      return;
    }
    if (c === "save") {
      if (item && "ref" in item && this.api) this.api.save(item.ref).then(() => this.say("Saved"), () => this.say("Couldn't save that. Try again."));
      return;
    }
    if (!item || !group || !this.actions) return this.say("Choose a speaker first");
    const fail = () => this.say("Couldn't add that. Try again.");
    this.say("ref" in item ? this.actions.playRef(group.id, item, c, fail) : this.actions.playItem(group.id, item, c, fail));
  }

  /** Edit mode renamed or deleted the open playlist; the view goes back itself on delete. */
  private onPlaylistChanged = (e: Event) => {
    const { ref, deleted } = (e as CustomEvent<{ ref: string; deleted: boolean }>).detail;
    if (deleted) forgetPlaylist(ref);
    this.libraryRev++;
  };

  private askCreate(provider: string) {
    this.manage = { mode: "create", heading: "New playlist", value: "", message: "", ref: provider };
    this.manageOpen = true;
  }

  private askManage(c: "rename" | "delete", item: MediaItem | MusicItem) {
    const provider = "ref" in item ? item.provider : "sonos";
    this.manage = c === "rename"
      ? { mode: "rename", heading: "Rename playlist", value: item.title, message: "", ref: playlistRef(item) }
      : { mode: "delete", heading: "Delete playlist", value: "", message: deleteMessage(item.title, provider), ref: playlistRef(item) };
    this.manageOpen = true;
  }

  private onManage(name: string) {
    const m = this.manage, api = this.api;
    this.manageOpen = false;
    if (!m || !api) return;
    if (m.mode === "create") {
      api.createMusicPlaylist(m.ref, name).then((item) => {
        this.libraryRev++; this.say("Created"); this.push({ kind: "music", item });
      }, () => this.say("Couldn't create"));
    } else if (m.mode === "rename") {
      api.renamePlaylist(m.ref, name).then(() => { this.libraryRev++; this.say("Renamed"); }, () => this.say("Couldn't rename"));
    } else if (m.mode === "delete") {
      api.deletePlaylist(m.ref).then(() => {
        forgetPlaylist(m.ref);
        if (this.pages.some((p) => playlistRef(p.item) === m.ref)) this.pages = this.pages.filter((p) => playlistRef(p.item) !== m.ref);
        this.libraryRev++; this.say("Deleted");
      }, () => this.say("Couldn't delete"));
    }
  }

  private child<T extends Element>(tag: string) { return this.renderRoot.querySelector(tag) as T | null; }

  private say(text: string) { this.toast = { text, seq: this.toast.seq + 1 }; }

  private searchModel() {
    if (!this.api) return null;
    return (this.search ??= new SearchModel(this.api, () => { this.searchRev++; }));
  }

  private onStatus() {
    const down = this.store?.status === "connecting" || this.store?.status === "closed";
    if (!down) return this.clearBanner();
    this.offlineTimer ??= setTimeout(() => { this.offline = true; }, OFFLINE_DELAY_MS);
  }

  private clearBanner() {
    if (this.offlineTimer) clearTimeout(this.offlineTimer);
    this.offlineTimer = null;
    this.offline = false;
  }

  private get over() { return this.sheet !== "none" || this.menuOpen || this.addOpen || this.editorOpen || this.automationOpen || this.manageOpen; }
  private wasOver = false;
  private wasLocked = false;
  private dockEl: Element | null = null;
  private headEl: Element | null = null;
  private stopDock: (() => void) | null = null;
  private stopHead: (() => void) | null = null;

  /** Two panes: Home beside the tab (split and wide, outside House mode). */
  private get panes() { return !this.house && (this.layout === "split" || this.layout === "wide"); }

  /** Keep --dock-h and --head-h in step with the measured dock and header (decision 116). */
  private watchLayout() {
    const root = this.shadowRoot;
    const dock = root?.querySelector(".dock") ?? null;
    if (dock !== this.dockEl) {
      this.stopDock?.();
      this.dockEl = dock;
      this.stopDock = dock ? watchHeight(dock, this, "--dock-h", () => dockClearance(dock.getBoundingClientRect(), Math.min(this.getBoundingClientRect().bottom, window.innerHeight))) : null;
    }
    const head = root?.querySelector("header") ?? null;
    if (head !== this.headEl) {
      this.stopHead?.();
      this.headEl = head;
      // House mode: the static header's bottom from re-app's content top; else the sticky header's own height.
      this.stopHead = head ? watchHeight(head, this, "--head-h", () => Math.round(this.house
        ? head.getBoundingClientRect().bottom - this.getBoundingClientRect().top + this.scrollTop
        : head.getBoundingClientRect().height)) : null;
    }
  }

  /** Keys scroll from what has focus, and the document can't: focus the content, unless the user is in a field.
   *  (`main`, not the host: tabindex=-1 on a shadow host would take everything inside out of the Tab order.) */
  private focusContent() {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    if (!a?.matches("input, textarea, select")) this.renderRoot.querySelector("main")?.focus({ preventScroll: true });
  }

  /**
   * Standalone: lock the app's scroller while a layer or pushed page is open, so the page behind can't move.
   * Embedded: tell the host (the HA card) when a sheet or layer opens or closes, so it can stop its own scrolling.
   */
  protected updated(changed: Map<string, unknown>) {
    this.toggleAttribute("view-only", !this.canEdit);
    const shell = !this.embedded && this.paired && !!this.store && !this.guest && !this.spotifyCallback;
    const opened = shell && !this.hasAttribute("app-scroll");
    this.toggleAttribute("app-scroll", shell);
    if (opened || (shell && changed.get("tab"))) this.focusContent();
    if (changed.get("tab")) this.scrollTop = 0; // Back from a pushed page doesn't change the tab, so it keeps its place
    this.watchLayout();
    const lock = shell && (this.over || this.pages.length > 0 || this.searching);
    if (lock !== this.wasLocked) { this.wasLocked = lock; setScrollLock(lock, this); }
    this.loadFavs();
    const over = this.over;
    if (over === this.wasOver) return;
    this.wasOver = over;
    this.dispatchEvent(new CustomEvent("roomencore-sheet", { detail: { open: over }, bubbles: true, composed: true }));
  }

  private houseHome(s: StoreLike["state"], group: Group | null, queue: QueueModel | null, openQueue: () => void) {
    return html`<re-house-home .state=${s} .group=${group} .actions=${this.actions}
      .queue=${queue} .rev=${this.queueRev} @queue=${openQueue}
      .scenes=${this.scenes} .canEdit=${this.canEdit} .shelves=${this.shelves}
      @toast=${(e: CustomEvent<string>) => this.say(e.detail)}
      @play-scene=${(e: CustomEvent<string>) => this.playScene(e.detail)}
      @edit-scene=${(e: CustomEvent<string>) => this.editScene(this.scenes.find((x) => x.id === e.detail) ?? null)}
      @new-scene=${() => this.editScene(null)}
      @expand=${() => { this.sheet = "player"; }}></re-house-home>`;
  }

  private async editHome() {
    this.sheet = "settings";
    await this.updateComplete;
    void this.child<SettingsPanel>("re-settings")?.showGroup("home");
  }

  private homeView(s: StoreLike["state"], group: Group | null, queue: QueueModel | null, openQueue: () => void) {
    return html`<re-home .state=${s} .group=${group} .actions=${this.actions}
      .queue=${queue} .rev=${this.queueRev} @queue=${openQueue}
      .scenes=${this.scenes} .canEdit=${this.canEdit} .shelves=${this.shelves} .panes=${this.panes} .nowCard=${this.panes && !group?.track}
      .editable=${!this.embedded} .httpsUrl=${this.httpsUrl} @edit-home=${() => void this.editHome()}
      @toast=${(e: CustomEvent<string>) => this.say(e.detail)}
      @play-scene=${(e: CustomEvent<string>) => this.playScene(e.detail)}
      @edit-scene=${(e: CustomEvent<string>) => this.editScene(this.scenes.find((x) => x.id === e.detail) ?? null)}
      @new-scene=${() => this.editScene(null)}
      @expand=${() => { this.sheet = "player"; }} @select=${(e: CustomEvent<string>) => this.store?.select(e.detail)}></re-home>`;
  }

  private tabView(group: Group | null) {
    return this.tab === "search"
      ? html`<re-search .model=${this.searchModel()} .rev=${this.searchRev} .group=${group} .actions=${this.actions}
        @toast=${(e: CustomEvent<string>) => this.say(e.detail)}></re-search>`
      : this.tab === "discover"
      ? html`<re-discover .api=${this.api} .group=${group} .actions=${this.actions} .rev=${this.libraryRev}
        @toast=${(e: CustomEvent<string>) => this.say(e.detail)}></re-discover>`
      : this.tab === "system"
      ? html`<re-system .state=${this.store?.state ?? null} .pairing=${!this.embedded} .httpsApi=${this.embedded ? null : this.api} .rev=${this.httpsRev}></re-system>`
      : html`<re-library ?house=${this.house} .api=${this.api} .rev=${this.libraryRev} .group=${group} .actions=${this.actions}
        @new-playlist=${(e: CustomEvent<{ provider: string }>) => this.askCreate(e.detail.provider)}
        @toast=${(e: CustomEvent<string>) => this.say(e.detail)}></re-library>`;
  }

  render() {
    if (this.spotifyCallback) return html`<div class="ambient"></div><re-spotify-callback></re-spotify-callback>`;
    if (this.guest) return html`<div class="ambient"></div><re-guest-party></re-guest-party>`;
    if (this.embedded && !this.store) {
      return html`<p class="note" role="status">${this.refused
        ? "RoomEncore refused Home Assistant's connection. Check the RoomEncore integration." : "Connecting to RoomEncore…"}</p>`;
    }
    if (!this.paired || !this.store) {
      return html`<div class="ambient"></div><re-pairing .notice=${this.pairNote} @paired=${(e: CustomEvent<string>) => this.connect(e.detail)}></re-pairing>`;
    }
    const s = this.store.state;
    const id = this.store.selectedGroupId;
    const group = (id ? s?.groups[id] : undefined) ?? null;
    const speakers = group && s ? group.member_ids.map((m) => s.speakers[m]).filter((r) => r !== undefined) : [];
    const art = group?.track?.art_url;
    const close = () => { this.sheet = "none"; };
    const queue = this.queueFor(id);
    const openQueue = () => { this.sheet = "queue"; };
    const queueFromPlayer = () => { this.queueBack = true; this.sheet = "queue"; };
    const closeQueue = () => { this.sheet = this.queueBack ? "player" : "none"; this.queueBack = false; };
    const over = this.over;
    const label = titleOf(this.tab, this.house);
    const spare = this.spareList;
    const showSpare = this.panes && this.spare && spare.items.length > 0;
    const home = this.tab === "home";
    // The Library takes the whole width on its own, except across two screens, where it fills the second beside Home.
    const solo = this.panes && (home ? !this.queueOpen : this.tab === "books" && screenSegments() < 2);
    const hasSearch = !this.house && this.layout !== "wide";
    const hasToggle = this.panes && home;
    const toggleQueue = () => { this.queueOpen = !this.queueOpen; saveAppearance({ queue: this.queueOpen }); };
    return html`
      <div class="ambient">${art ? html`<img src=${artSrc(art)} alt="" />` : nothing}</div>
      <div class="stage" ?data-back=${over} ?data-covered=${this.pages.length > 0 || this.searching} ?inert=${over || this.pages.length > 0 || this.searching}>
        <header>
          ${statusCorner(group?.name, connState(this.offline), () => { this.sheet = "speakers"; })}
          ${this.house && this.tab !== "home" ? html`<h1>${label}</h1>` : nothing}
          ${hasSearch ? html`<button class="gear glass lead" data-open-search aria-label="Search" @click=${() => this.openSearch()}>${icon("search")}</button>` : nothing}
          ${hasToggle ? html`<button class=${hasSearch ? "gear glass after" : "gear glass lead"} data-queue-toggle aria-label=${this.queueOpen ? "Hide queue" : "Show queue"} aria-pressed=${this.queueOpen ? "true" : "false"} @click=${toggleQueue}>${icon("queue")}</button>` : nothing}
          ${this.embedded ? nothing : html`<button class=${this.house ? "gear glass" : hasSearch || hasToggle ? "gear glass after" : "gear glass lead"} aria-label="Settings" @click=${() => { this.sheet = "settings"; }}>${icon("settings")}</button>`}
        </header>
        <main tabindex=${this.embedded ? nothing : "-1"} @open=${this.onOpen} @browse-services=${() => { this.sheet = "accounts"; }}
          @open-sheet=${(e: CustomEvent<SheetName>) => { this.sheet = e.detail; }}
          @link-service=${() => { this.sheet = "accounts"; }} @services=${() => { this.sheet = "accounts"; }}>
          ${this.panes ? html`<div class="panes" ?data-spare=${showSpare} ?data-solo=${solo}>
              ${this.tab === "books" && screenSegments() < 2 ? nothing : html`<section class="pane side">${this.homeView(s, group, queue, openQueue)}</section>`}
              ${home && solo ? nothing : html`<section class="pane main">${home
                ? html`<re-queue inline open .links=${this.links} .group=${group} .model=${queue} .rev=${this.queueRev} .actions=${this.actions}></re-queue>`
                : html`<h1>${label}</h1>${this.tabView(group)}`}</section>`}
              ${showSpare ? html`<section class="pane spare" aria-label=${spare.title}>
                <re-spare-column .heading=${spare.title} .items=${spare.items} .group=${group} .actions=${this.actions}
                  @toast=${(e: CustomEvent<string>) => this.say(e.detail)}></re-spare-column></section>` : nothing}</div>`
            : html`${this.house ? nothing : html`<h1>${label}</h1>`}${this.tab === "home"
              ? this.house ? this.houseHome(s, group, queue, openQueue) : this.homeView(s, group, queue, openQueue)
              : this.tabView(group)}`}
        </main>
      </div>
      ${this.searching ? html`<div class="push" data-search ?data-covered=${this.pages.length > 0} ?inert=${over || this.pages.length > 0}
        @open=${this.onOpen} @link-service=${() => { this.sheet = "accounts"; }} @toast=${(e: CustomEvent<string>) => this.say(e.detail)}>
        <re-search-page .model=${this.searchModel()} .rev=${this.searchRev} .group=${group} .actions=${this.actions}
          @back=${() => { this.searching = false; }}></re-search-page></div>` : nothing}
      ${repeat(this.pages, (p) => p, (p) =>
        html`<div class="push" ?data-covered=${p !== this.pages[this.pages.length - 1]} ?inert=${over || p !== this.pages[this.pages.length - 1]}
          @link-service=${() => this.relink()} @open=${(e: CustomEvent<MediaItem | MusicItem>) => this.onOpen(e, this.pages)}>${this.pushedView(p, group)}</div>`)}
      <div class="dock" ?data-back=${over} ?inert=${over}>
        ${!this.house || this.tab !== "home" ? html`<re-mini-player .group=${group} .actions=${this.actions} ?house=${this.house} ?bar=${this.panes}
          @queue=${openQueue} @group=${() => { this.sheet = "group"; }} @expand=${() => { this.sheet = "player"; }}></re-mini-player>` : nothing}
        <nav class="glass" aria-label="Main">
          ${!this.house && this.layout === "wide" ? html`<button class="find" data-open-search aria-label="Search" aria-current=${this.searching ? "page" : "false"} @click=${() => this.openSearch()}>${icon("search")}Search</button>` : nothing}
          ${destinations(this.house).map((d) => html`<button aria-current=${this.tab === d.tab && !this.searching ? "page" : "false"} @click=${() => { this.tab = d.tab; this.pages = []; this.searching = false; }}>${this.house ? html`<i>${icon(d.tab)}</i>${d.label}` : html`${icon(d.tab)}${d.label}`}</button>`)}
        </nav>
      </div>
      <re-toast .message=${this.toast.text} .seq=${this.toast.seq}></re-toast>
      <re-install-hint></re-install-hint>
      <re-now-playing ?house=${this.house} ?open=${this.sheet === "player"} .group=${group} .speakers=${speakers} .actions=${this.actions}
        .queue=${queue} .rev=${this.queueRev} .links=${this.links}
        @close=${close} @queue=${queueFromPlayer}></re-now-playing>
      <re-queue ?house=${this.house} .links=${this.links} ?open=${this.sheet === "queue"} .group=${group} .model=${queue} .rev=${this.queueRev} .actions=${this.actions}
        @close=${closeQueue}></re-queue>
      <re-speaker-switcher ?house=${this.house} ?open=${this.sheet === "speakers"} .groups=${s ? Object.values(s.groups).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : []}
        .selected=${id} @close=${close} @group=${() => { this.sheet = "group"; }}
        @select=${(e: CustomEvent<string>) => { this.store?.select(e.detail); close(); }}></re-speaker-switcher>
      <re-services ?open=${this.sheet === "services"} .api=${this.api} .canEdit=${this.canEdit} @close=${close}
        @linked=${() => { this.libraryRev++; this.search?.refresh(); this.loadProviders(); }}></re-services>
      <re-accounts ?open=${this.sheet === "accounts"} .api=${this.api} .canEdit=${this.canEdit} @close=${close}
        @changed=${() => this.accountsChanged()}
        @add-service=${(e: Event) => { e.stopPropagation(); this.sheet = "add-service"; }}
        @services=${(e: Event) => { e.stopPropagation(); this.sheet = "services"; }}></re-accounts>
      <re-add-service ?open=${this.sheet === "add-service"} .api=${this.api} .canEdit=${this.canEdit}
        @close=${() => { this.sheet = "accounts"; }} @changed=${() => this.accountsChanged()}></re-add-service>
      <re-settings ?open=${this.sheet === "settings"} .api=${this.api} .canEdit=${this.canEdit} ?house=${this.house} ?wide=${this.layout === "wide"} @close=${close}
        @automations=${(e: Event) => { e.stopPropagation(); this.sheet = "automations"; }}
        @party=${(e: Event) => { e.stopPropagation(); this.sheet = "party"; }} .pairing=${!this.embedded}
        @pair-phone=${(e: Event) => { e.stopPropagation(); this.sheet = "pair-phone"; }}></re-settings>
      <re-pair-phone ?open=${this.sheet === "pair-phone"} .api=${this.api} @close=${close}></re-pair-phone>
      <re-https ?open=${this.sheet === "https"} .api=${this.api} @close=${() => { close(); this.httpsRev++; }}></re-https>
      <re-party-sheet ?open=${this.sheet === "party"} .api=${this.api} .canEdit=${this.canEdit} .selected=${id}
        .groups=${s ? Object.values(s.groups).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : []} @close=${close}></re-party-sheet>
      <re-automations ?open=${this.sheet === "automations"} .api=${this.api} .canEdit=${this.canEdit}
        .speakers=${s ? Object.values(s.speakers) : []} .scenes=${this.scenes} @close=${close}
        @edit=${(e: CustomEvent<Automation | null>) => { e.stopPropagation(); this.automation = e.detail; this.template = null; this.automationOpen = true; }}
        @new-from-template=${(e: CustomEvent<AutomationDraft>) => { e.stopPropagation(); this.automation = null; this.template = e.detail; this.automationOpen = true; }}
        @ran=${(e: CustomEvent<Automation>) => this.say(`Ran ${e.detail.name}`)}></re-automations>
      <re-automation-editor ?open=${this.automationOpen} .automation=${this.automation} .template=${this.template}
        .automations=${this.child<AutomationsView>("re-automations")?.automations ?? []}
        .speakers=${s ? Object.values(s.speakers) : []} .scenes=${this.scenes} .api=${this.api}
        @saved=${() => void this.child<AutomationsView>("re-automations")?.refresh()}
        @duplicated=${(e: CustomEvent<Automation>) => { e.stopPropagation(); void this.child<AutomationsView>("re-automations")?.refresh(); this.automation = e.detail; }}
        @close=${(e: Event) => { e.stopPropagation(); this.automationOpen = false; }}></re-automation-editor>
      <re-item-menu ?open=${this.menuOpen} .heading=${this.menu?.heading ?? ""} .choices=${this.menu?.choices ?? []} .service=${this.menu?.service ?? ""}
        @choose=${(e: CustomEvent<MenuChoice>) => this.onChoose(e.detail, group)} @close=${() => { this.menuOpen = false; }}></re-item-menu>
      <re-playlist-sheet ?house=${this.house} ?open=${this.addOpen} .api=${this.api} .source=${this.adding}
        @toast=${(e: CustomEvent<string>) => this.say(e.detail)} @close=${() => { this.addOpen = false; }}></re-playlist-sheet>
      <re-playlist-manage-sheet ?open=${this.manageOpen} .mode=${this.manage?.mode ?? "create"} .heading=${this.manage?.heading ?? ""}
        .value=${this.manage?.value ?? ""} .message=${this.manage?.message ?? ""}
        @submit=${(e: CustomEvent<string>) => this.onManage(e.detail)} @close=${() => { this.manageOpen = false; }}></re-playlist-manage-sheet>
      <re-scene-editor ?house=${this.house} ?open=${this.editorOpen} .scene=${this.editing} .speakers=${s ? Object.values(s.speakers) : []} .api=${this.api}
        @saved=${() => void this.loadScenes()} @close=${() => { this.editorOpen = false; }}></re-scene-editor>
      <re-group-sheet ?open=${this.sheet === "group"} .state=${s} .group=${group} .actions=${this.actions}
        @close=${close}></re-group-sheet>`;
  }
}
