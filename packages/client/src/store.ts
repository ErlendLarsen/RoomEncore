import { ApiError } from "./api";
import type { SocketStatus } from "./socket";
import type { AutomationMessage } from "./automations";
import type { HouseholdState, MusicEvent, ServerMessage } from "./types";

export type StoreEvent =
  | { type: "change" }
  | { type: "error"; error: unknown }
  | { type: "auth_required" }
  | { type: "queue_changed"; group_id: string; queue_version: number }
  | { type: "scenes_changed" }
  | { type: "party_changed" }
  | MusicEvent
  | AutomationMessage;

export interface SocketHandle { start(): void; stop(): void }
export type SocketFactory = (
  onMessage: (m: ServerMessage) => void, onStatus: (s: SocketStatus) => void) => SocketHandle;

type Patch = (s: HouseholdState) => HouseholdState;
interface Overlay { id: number; patch: Patch; settled: boolean }

const SETTLE_MS = 1000; // a settled overlay waits this long for the server's state push

/**
 * Household state from the server, with optimistic overlays on top.
 * An overlay shows at once, stays while its call runs, and is dropped when the next
 * server state arrives after the call settles (or after SETTLE_MS), so the server wins.
 */
export class HouseholdStore {
  private server: HouseholdState | null = null;
  private overlays = new Map<string, Overlay>();
  private listeners = new Set<(e: StoreEvent) => void>();
  private socket: SocketHandle;
  private seq = 0;
  private authRequired = false;
  private selected: string | null = null;
  private stateVersion = 0; // bumped on every server state, so a slow refetch can't overwrite a newer push
  status: SocketStatus = "connecting";

  constructor(private api: { getState(): Promise<HouseholdState> }, socketFactory: SocketFactory) {
    this.socket = socketFactory((m) => this.onMessage(m), (s) => this.onStatus(s));
  }

  async start(): Promise<void> {
    this.authRequired = false;
    this.socket.start();
    await this.load();
  }

  stop(): void { this.socket.stop(); }

  subscribe(fn: (e: StoreEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get state(): HouseholdState | null {
    let s = this.server;
    if (!s) return null;
    for (const o of this.overlays.values()) s = o.patch(s);
    return s;
  }

  /** True while an optimistic overlay under this key is still shown (its call runs, or the server's state is awaited). */
  isPending(key: string): boolean { return this.overlays.has(key); }

  get selectedGroupId(): string | null { return this.selected; }

  select(groupId: string): void {
    this.selected = groupId;
    this.emit({ type: "change" });
  }

  async act(patch: Patch, call: () => Promise<unknown>, key: string): Promise<void> {
    const id = ++this.seq;
    this.overlays.delete(key); // re-insert so the newest overlay applies last
    this.overlays.set(key, { id, patch, settled: false });
    this.emit({ type: "change" });
    try {
      await call();
      const o = this.overlays.get(key);
      if (o?.id === id) {
        o.settled = true;
        setTimeout(() => this.drop(key, id), SETTLE_MS);
      }
    } catch (error) {
      this.drop(key, id);
      this.emit({ type: "error", error });
      if (error instanceof ApiError && error.code === "unauthorized") this.requireAuth();
    }
  }

  private drop(key: string, id: number): void {
    if (this.overlays.get(key)?.id !== id) return;
    this.overlays.delete(key);
    if (this.server) this.reselect(this.state!); // the dropped overlay may have held the selected group
    this.emit({ type: "change" });
  }

  private async load(): Promise<void> {
    const version = this.stateVersion;
    try {
      const state = await this.api.getState();
      if (this.stateVersion === version) this.setServer(state);
    } catch (error) {
      if (error instanceof ApiError && error.code === "unauthorized") this.requireAuth();
      else this.emit({ type: "error", error });
    }
  }

  private setServer(state: HouseholdState): void {
    this.server = state;
    this.stateVersion++;
    for (const [key, o] of this.overlays) if (o.settled) this.overlays.delete(key);
    this.reselect(state);
    this.emit({ type: "change" });
  }

  /** Keep following the selected speaker when its group changes; else pick a sensible group. */
  private reselect(state: HouseholdState): void {
    if (this.selected && state.groups[this.selected]) return;
    const speaker = this.selected ? state.speakers[this.selected] : undefined;
    if (speaker && state.groups[speaker.group_id]) {
      this.selected = speaker.group_id;
      return;
    }
    const groups = Object.values(state.groups).sort((a, b) => a.name.localeCompare(b.name));
    this.selected = (groups.find((g) => g.playback === "playing") ?? groups[0])?.id ?? null;
  }

  private onMessage(m: ServerMessage): void {
    if (m.type === "state") this.setServer(m.state);
    else if (m.type === "queue_changed" || m.type === "scenes_changed" || m.type === "music_accounts_changed"
      || m.type === "playlist_changed" || m.type === "notice" || m.type === "automations_changed"
      || m.type === "settings_changed" || m.type === "automation_ran" || m.type === "party_changed") this.emit(m);
    else if (m.type === "error") this.emit({ type: "error", error: m });
  }

  private onStatus(s: SocketStatus): void {
    const reopened = s === "open" && this.status !== "open";
    this.status = s;
    if (s === "unauthorized") this.requireAuth();
    this.emit({ type: "change" });
    if (reopened && this.server) void this.load();
  }

  private requireAuth(): void {
    if (this.authRequired) return;
    this.authRequired = true;
    this.emit({ type: "auth_required" });
  }

  private emit(e: StoreEvent): void {
    for (const fn of this.listeners) fn(e);
  }
}
