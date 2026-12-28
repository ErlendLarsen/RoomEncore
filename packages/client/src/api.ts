import type {
  EnqueueMode, HouseholdState, HttpsStatus, MediaItem, MediaListSection, MusicService, QueuePage, Repeat, SpeakerEq, Scene, SceneDraft,
  SearchSection,
} from "./types";
import type {
  ArtistPage, CatalogService, ConnectStep, HistoryItem, HomeLayout, HomePins, HomeSection, MusicItem, MusicLinks, MusicPage, MusicProvider, SearchGroup,
  Shelf, SuggestedItem,
} from "./music";
import type { AppSettings, Automation, AutomationDraft, Catalog, Location, Run, TestResult } from "./automations";
import type { HostParty, Party, PartyGuest, PartyRequest, PartySettings } from "./party";
import type { PairingCode } from "./pairing";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? `${status} ${code}`);
    this.name = "ApiError";
  }
}

const enc = encodeURIComponent;

function listQuery(o: { limit?: number; speakerId?: string }): string {
  const p = new URLSearchParams();
  if (o.limit !== undefined) p.set("limit", String(o.limit));
  if (o.speakerId !== undefined) p.set("speaker_id", o.speakerId);
  const q = p.toString();
  return q ? `?${q}` : "";
}

/** One JSON call: bearer token when given, `ApiError(status, code, detail)` on failure. Shared with GuestApi. */
export async function jsonRequest<T>(fetchFn: typeof fetch, url: string, method: string, token: string | null,
                                     body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetchFn(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  const text = await res.text();
  let data: any;
  try { data = text ? JSON.parse(text) : undefined; } catch {
    if (!res.ok) throw new ApiError(res.status, "http_error"); // e.g. a plain-text 500
    throw new ApiError(res.status, "bad_response");
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "http_error",
    typeof data?.detail === "string" ? data.detail : undefined);
  return data as T;
}

/** Typed calls for every /api/v1 route. Positions are 0-based, volumes 0–100. */
export class ApiClient {
  constructor(private baseUrl: string, private token: string,
              private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    return jsonRequest<T>(this.fetchFn, `${this.baseUrl}/api/v1${path}`, method, this.token, body, signal);
  }

  health() { return this.req<{ status: string; version: string; https_url?: string | null }>("GET", "/health"); }
  getState() { return this.req<HouseholdState>("GET", "/state"); }

  play(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/play`); }
  pause(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/pause`); }
  next(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/next`); }
  previous(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/previous`); }
  seek(g: string, position_s: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/seek`, { position_s });
  }
  setGroupVolume(g: string, volume: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/volume`, { volume });
  }
  setPlayMode(g: string, mode: { shuffle?: boolean; repeat?: Repeat }) {
    return this.req<void>("POST", `/groups/${enc(g)}/play-mode`, mode);
  }
  setCrossfade(g: string, on: boolean) {
    return this.req<void>("POST", `/groups/${enc(g)}/crossfade`, { on });
  }
  /** `null` (or 0) clears the timer. */
  setSleepTimer(g: string, minutes: number | null) {
    return this.req<void>("POST", `/groups/${enc(g)}/sleep-timer`, { minutes });
  }
  setSpeakerEq(r: string, eq: SpeakerEq) {
    return this.req<void>("POST", `/speakers/${enc(r)}/eq`, eq);
  }
  setSpeakerVolume(r: string, volume: number) {
    return this.req<void>("POST", `/speakers/${enc(r)}/volume`, { volume });
  }
  setSpeakerMute(r: string, muted: boolean) {
    return this.req<void>("POST", `/speakers/${enc(r)}/mute`, { muted });
  }
  async regroup(coordinator_id: string, member_ids: string[]): Promise<string> {
    const r = await this.req<{ group_id: string }>("PUT", "/groups", { coordinator_id, member_ids });
    return r.group_id;
  }
  ungroup(r: string) { return this.req<void>("POST", `/speakers/${enc(r)}/ungroup`); }

  getQueue(g: string, offset = 0, limit = 100) {
    return this.req<QueuePage>("GET", `/groups/${enc(g)}/queue?offset=${offset}&limit=${limit}`);
  }
  enqueue(g: string, uri: string, mode: EnqueueMode, metadata?: string) {
    return this.req<{ accepted: boolean }>("POST", `/groups/${enc(g)}/queue`, { uri, mode, metadata });
  }
  /** Back to the queue, at the track it was on before a station or episode took over. */
  resumeQueue(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/queue/resume`); }
  /** Drop the songs before the current one; the current song keeps playing. */
  clearPlayed(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/queue/clear-played`); }
  clearQueue(g: string) { return this.req<void>("DELETE", `/groups/${enc(g)}/queue`); }
  removeFromQueue(g: string, position: number) {
    return this.req<void>("DELETE", `/groups/${enc(g)}/queue/${position}`);
  }
  moveInQueue(g: string, from_position: number, to_position: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/queue/move`, { from_position, to_position });
  }
  playFromQueue(g: string, position: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/queue/${position}/play`);
  }

  // Music and library: envelopes ({sections}, {items}, {id}, {url}) are unwrapped here.
  async search(q: string, kinds?: string[], limit = 20, signal?: AbortSignal): Promise<SearchSection[]> {
    const k = kinds?.length ? `&kinds=${enc(kinds.join(","))}` : "";
    const r = await this.req<{ sections: SearchSection[] }>(
      "GET", `/music/search?q=${enc(q)}${k}&limit=${limit}`, undefined, signal);
    return r.sections;
  }
  album(service: string, id: string) {
    return this.req<{ album: MediaItem; tracks: MediaItem[] }>(
      "GET", `/music/albums/${enc(service)}/${enc(id)}`);
  }
  musicServices() { return this.req<MusicService[]>("GET", "/music/services"); }
  async beginLink(name: string): Promise<string> {
    return (await this.req<{ url: string }>("POST", `/music/services/${enc(name)}/link`)).url;
  }
  async completeLink(name: string): Promise<void> {
    await this.req<{ linked: boolean }>("POST", `/music/services/${enc(name)}/link/complete`);
  }
  async favorites(): Promise<MediaItem[]> {
    return (await this.req<{ items: MediaItem[] }>("GET", "/library/favorites")).items;
  }
  /** Dashboard lists (favourites, playlists, recent, suggestions); `speakerId` narrows recent and suggestions. */
  async media(sections: string[], limit: number, speakerId?: string): Promise<MediaListSection[]> {
    const p = new URLSearchParams({ sections: sections.join(","), limit: String(limit) });
    if (speakerId) p.set("speaker_id", speakerId);
    return (await this.req<{ sections: MediaListSection[] }>("GET", `/media?${p}`)).sections;
  }
  async playlists(): Promise<MediaItem[]> {
    return (await this.req<{ items: MediaItem[] }>("GET", "/library/playlists")).items;
  }
  playlistItems(id: string, offset = 0, limit = 100) {
    return this.req<{ items: MediaItem[]; total: number }>(
      "GET", `/library/playlists/${enc(id)}/items?offset=${offset}&limit=${limit}`);
  }
  async createPlaylist(title: string): Promise<string> {
    return (await this.req<{ id: string }>("POST", "/library/playlists", { title })).id;
  }
  addToPlaylist(id: string, what: { uri: string; metadata?: string }
                | { group_id: string; queue_position: number }) {
    return this.req<void>("POST", `/library/playlists/${enc(id)}/items`, what);
  }

  scenes() { return this.req<Scene[]>("GET", "/scenes"); }
  settings() { return this.req<AppSettings>("GET", "/settings"); }
  setLocation(l: Location) { return this.req<{ accepted: boolean }>("PUT", "/settings/location", l); }
  setCountry(country: string | null) { return this.req<AppSettings>("PUT", "/settings/country", { country }); }
  setAwayMode(enabled: boolean) { return this.req<AppSettings>("PUT", "/settings/away", { enabled }); }
  setHistoryEnabled(enabled: boolean) { return this.req<AppSettings>("PUT", "/settings/history", { enabled }); }
  setTidyQueue(enabled: boolean) { return this.req<AppSettings>("PUT", "/settings/tidy-queue", { enabled }); }
  homeLayout() { return this.req<HomeLayout>("GET", "/settings/home"); }
  setHomeLayout(sections: HomeSection[]) { return this.req<HomeLayout>("PUT", "/settings/home", { sections }); }
  resetHomeLayout() { return this.req<HomeLayout>("DELETE", "/settings/home"); }
  pins() { return this.req<HomePins>("GET", "/settings/home/pins"); }
  setPins(list: string, items: MusicItem[]) { return this.req<HomePins>("PUT", `/settings/home/pins/${enc(list)}`, { items }); }
  pinItem(list: string, item: MusicItem) { return this.req<HomePins>("POST", `/settings/home/pins/${enc(list)}/items`, item); }
  unpinItem(list: string, ref: string) { return this.req<HomePins>("DELETE", `/settings/home/pins/${enc(list)}/items?ref=${enc(ref)}`); }
  clearHistory() { return this.req<void>("DELETE", "/history"); }
  recent(opts: { limit?: number; speakerId?: string } = {}) {
    return this.req<{ items: HistoryItem[] }>("GET", `/history/recent${listQuery(opts)}`);
  }
  suggestions(opts: { limit?: number; speakerId?: string } = {}) {
    return this.req<{ items: SuggestedItem[] }>("GET", `/suggestions${listQuery(opts)}`);
  }
  timezones() { return this.req<string[]>("GET", "/settings/timezones"); }
  automationCatalog() { return this.req<Catalog>("GET", "/automations/catalog"); }
  automations() { return this.req<Automation[]>("GET", "/automations"); }
  getAutomation(id: string) { return this.req<Automation>("GET", `/automations/${enc(id)}`); }
  createAutomation(d: AutomationDraft) { return this.req<Automation>("POST", "/automations", d); }
  updateAutomation(id: string, d: AutomationDraft) { return this.req<Automation>("PUT", `/automations/${enc(id)}`, d); }
  deleteAutomation(id: string) { return this.req<void>("DELETE", `/automations/${enc(id)}`); }
  setAutomationEnabled(id: string, enabled: boolean) {
    return this.req<Automation>("PUT", `/automations/${enc(id)}/enabled`, { enabled });
  }
  runAutomation(id: string) { return this.req<{ accepted: boolean }>("POST", `/automations/${enc(id)}/run`); }
  duplicateAutomation(id: string) { return this.req<Automation>("POST", `/automations/${enc(id)}/duplicate`); }
  testAutomation(d: AutomationDraft & { id?: string }) { return this.req<TestResult>("POST", "/automations/test", d); }
  testSavedAutomation(id: string) { return this.req<TestResult>("POST", `/automations/${enc(id)}/test`); }
  automationRuns(id: string) { return this.req<Run[]>("GET", `/automations/${enc(id)}/runs`); }
  createScene(d: SceneDraft) { return this.req<Scene>("POST", "/scenes", d); }
  updateScene(id: string, d: SceneDraft) { return this.req<Scene>("PUT", `/scenes/${enc(id)}`, d); }
  deleteScene(id: string) { return this.req<void>("DELETE", `/scenes/${enc(id)}`); }
  playScene(id: string) { return this.req<{ accepted: boolean }>("POST", `/scenes/${enc(id)}/play`); }

  // -- party (M6): the host side; guests use GuestApi ------------------------------------
  party() { return this.req<HostParty>("GET", "/party"); }
  startParty(s: PartySettings) { return this.req<Party>("PUT", "/party", s); }
  endParty() { return this.req<void>("DELETE", "/party"); }
  rotatePartyCode() { return this.req<Party>("POST", "/party/code"); }
  approveRequest(id: number) { return this.req<PartyRequest>("POST", `/party/requests/${id}/approve`); }
  rejectRequest(id: number) { return this.req<void>("POST", `/party/requests/${id}/reject`); }
  removeRequest(id: number) { return this.req<void>("DELETE", `/party/requests/${id}`); }
  blockGuest(id: number, blocked: boolean) { return this.req<PartyGuest>("PUT", `/party/guests/${id}`, { blocked }); }
  /** A 6-digit code a new phone claims for this token (5 minutes, one use). */
  createPairingCode() { return this.req<PairingCode>("POST", "/pairing"); }
  httpsStatus() { return this.req<HttpsStatus>("GET", "/settings/https"); }
  /** `null` clears it; the join link then uses the address the app was opened on. */
  setPublicUrl(url: string | null) { return this.req<AppSettings>("PUT", "/settings/public-url", { url }); }

  // -- music providers (M3) --------------------------------------------------------------
  providers() { return this.req<MusicProvider[]>("GET", "/music/providers"); }
  services() { return this.req<CatalogService[]>("GET", "/music/catalog"); }
  addService(id: number) { return this.req<MusicProvider>("POST", `/music/catalog/${id}`); }
  removeService(id: number) { return this.req<void>("DELETE", `/music/catalog/${id}`); }
  async home(): Promise<Shelf[]> {
    return (await this.req<{ shelves: Shelf[] }>("GET", "/music/home")).shelves;
  }
  /** One service's own shelves, for its Library page. */
  async providerHome(provider: string): Promise<Shelf[]> {
    return (await this.req<{ shelves: Shelf[] }>("GET", `/music/${enc(provider)}/home`)).shelves;
  }
  /** One service's Discover shelves (empty when it has none or isn't connected). Rejects 409 when it needs relinking. */
  async discover(provider: string): Promise<Shelf[]> {
    return (await this.req<{ shelves: Shelf[] }>("GET", `/music/${enc(provider)}/discover`)).shelves;
  }
  async searchAll(q: string, opts: { kinds?: string[]; providers?: string[]; limit?: number } = {},
                  signal?: AbortSignal): Promise<SearchGroup[]> {
    let qs = `q=${enc(q)}`;
    if (opts.kinds?.length) qs += `&kinds=${enc(opts.kinds.join(","))}`;
    if (opts.providers?.length) qs += `&providers=${enc(opts.providers.join(","))}`;
    if (opts.limit !== undefined) qs += `&limit=${opts.limit}`;
    return (await this.req<{ groups: SearchGroup[] }>("GET", `/search?${qs}`, undefined, signal)).groups;
  }
  searchMore(provider: string, kind: string, q: string, cursor: string, limit?: number) {
    const l = limit === undefined ? "" : `&limit=${limit}`;
    return this.req<MusicPage>("GET",
      `/search/more?provider=${enc(provider)}&kind=${enc(kind)}&q=${enc(q)}&cursor=${enc(cursor)}${l}`);
  }
  item(ref: string) { return this.req<MusicItem>("GET", `/music/items/${enc(ref)}`); }
  links(ref: string) { return this.req<MusicLinks>("GET", `/music/items/${enc(ref)}/links`); }
  artist(ref: string) { return this.req<ArtistPage>("GET", `/music/artists/${enc(ref)}`); }
  children(ref: string, cursor?: string) {
    const c = cursor ? `?cursor=${enc(cursor)}` : "";
    return this.req<MusicPage>("GET", `/music/items/${enc(ref)}/children${c}`);
  }
  library(provider: string, kind: string, cursor?: string) {
    const c = cursor ? `?cursor=${enc(cursor)}` : "";
    return this.req<MusicPage>("GET", `/music/${enc(provider)}/library/${enc(kind)}${c}`);
  }
  /** Queue a song and similar ones. */
  radio(groupId: string, ref: string) {
    return this.req<{ accepted: boolean }>("POST", `/groups/${enc(groupId)}/radio`, { ref });
  }
  playRef(groupId: string, ref: string, mode: EnqueueMode = "play_now", context?: string,
          start?: number) {
    const body: Record<string, unknown> = { ref, mode };
    if (context !== undefined) body.context = context;
    if (start !== undefined) body.start = start;
    return this.req<{ accepted: boolean }>("POST", `/groups/${enc(groupId)}/queue/items`, body);
  }
  createMusicPlaylist(provider: string, name: string) {
    return this.req<MusicItem>("POST", `/music/${enc(provider)}/playlists`, { name });
  }
  addToMusicPlaylist(ref: string, refs: string[], position?: number) {
    const body: Record<string, unknown> = { refs };
    if (position !== undefined) body.position = position;
    return this.req<{ duplicates: string[] }>("POST", `/music/playlists/${enc(ref)}/items`, body);
  }
  removeFromPlaylist(ref: string, entries: string[]) {
    return this.req<void>("DELETE", `/music/playlists/${enc(ref)}/items`, { entries });
  }
  reorderPlaylist(ref: string, entries: string[]) {
    return this.req<void>("PUT", `/music/playlists/${enc(ref)}/order`, { entries });
  }
  renamePlaylist(ref: string, name: string) {
    return this.req<void>("PATCH", `/music/playlists/${enc(ref)}`, { name });
  }
  deletePlaylist(ref: string) { return this.req<void>("DELETE", `/music/playlists/${enc(ref)}`); }
  save(ref: string) { return this.req<void>("PUT", `/music/library/${enc(ref)}`); }
  unsave(ref: string) { return this.req<void>("DELETE", `/music/library/${enc(ref)}`); }
  connect(provider: string, body: Record<string, unknown> = {}) {
    return this.req<ConnectStep>("POST", `/music/accounts/${enc(provider)}/connect`, body);
  }
  completeConnect(provider: string, body: Record<string, unknown>) {
    return this.req<ConnectStep>("POST", `/music/accounts/${enc(provider)}/complete`, body);
  }
  disconnect(provider: string, which?: string) {
    const w = which ? `?which=${enc(which)}` : "";
    return this.req<void>("DELETE", `/music/accounts/${enc(provider)}${w}`);
  }
}
