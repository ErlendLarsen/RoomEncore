import type { ApiClient, EnqueueMode, Group, HouseholdState, HouseholdStore, MediaItem, MusicItem, Repeat, Speaker, SpeakerEq } from "@roomencore/client";
import { type GroupRequest, regroupPatch, tileGroupAction } from "./grouping";
import { needsRelink } from "./error-text";
import { progressAt } from "./progress";
import { throttle } from "./throttle";

const SLIDER_MS = 150;
const RELINK = "Sign in to that service again in Music accounts";
const NEXT_REPEAT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };

const withGroup = (id: string, f: (g: Group) => Partial<Group>) => (s: HouseholdState): HouseholdState => {
  const g = s.groups[id];
  return g ? { ...s, groups: { ...s.groups, [id]: { ...g, ...f(g) } } } : s;
};
const withSpeaker = (id: string, f: (r: Speaker) => Partial<Speaker>) => (s: HouseholdState): HouseholdState => {
  const r = s.speakers[id];
  return r ? { ...s, speakers: { ...s.speakers, [id]: { ...r, ...f(r) } } } : s;
};

/** Every control in the app: an optimistic patch plus the API call, through the store. */
export class Actions {
  private sliders = new Map<string, (v: number) => Promise<void>>();
  private queueCalls = new Map<string, Promise<unknown>>();
  private edits = 0;

  constructor(private store: Pick<HouseholdStore, "act" | "state" | "select" | "selectedGroupId" | "isPending">, private api: ApiClient,
    private say?: (text: string) => void) {}

  /** A refused play: say to sign in again when the service's link is gone, else leave it to the caller's own message. */
  private refused(e: unknown, onError?: () => void) {
    if (this.say && needsRelink(e)) this.say(RELINK);
    else onError?.();
  }

  private group(id: string) { return this.store.state?.groups[id]; }

  private slider(key: string, send: (v: number) => Promise<unknown>) {
    let t = this.sliders.get(key);
    if (!t) this.sliders.set(key, (t = throttle(send, SLIDER_MS)));
    return t;
  }

  togglePlay(g: string) {
    const playing = this.group(g)?.playback === "playing";
    const now = Date.now();
    void this.store.act(
      withGroup(g, (x) => playing
        ? { playback: "paused", position_s: progressAt(x, now), position_at: now / 1000 } // freeze the bar where it is
        : { playback: "playing", position_at: now / 1000 }),
      () => (playing ? this.api.pause(g) : this.api.play(g)), `play:${g}`);
  }

  next(g: string) { void this.store.act((s) => s, () => this.api.next(g), `skip:${g}`); }
  previous(g: string) { void this.store.act((s) => s, () => this.api.previous(g), `skip:${g}`); }

  seek(g: string, position_s: number) {
    void this.store.act(withGroup(g, () => ({ position_s, position_at: Date.now() / 1000 })),
      () => this.api.seek(g, position_s), `seek:${g}`);
  }

  toggleShuffle(g: string) {
    const shuffle = !this.group(g)?.shuffle;
    void this.store.act(withGroup(g, () => ({ shuffle })), () => this.api.setPlayMode(g, { shuffle }), `shuffle:${g}`);
  }

  cycleRepeat(g: string) {
    const repeat = NEXT_REPEAT[this.group(g)?.repeat ?? "off"];
    void this.store.act(withGroup(g, () => ({ repeat })), () => this.api.setPlayMode(g, { repeat }), `repeat:${g}`);
  }

  setSpeakerEq(r: string, eq: SpeakerEq) {
    const key = Object.keys(eq).sort().join(",");
    void this.store.act(withSpeaker(r, () => eq), () => this.api.setSpeakerEq(r, eq), `eq:${r}:${key}`);
  }

  setCrossfade(g: string, on: boolean) {
    void this.store.act(withGroup(g, () => ({ crossfade: on })), () => this.api.setCrossfade(g, on), `crossfade:${g}`);
  }

  /** `null` turns the timer off. */
  setSleepTimer(g: string, minutes: number | null) {
    const now = Date.now() / 1000;
    void this.store.act(
      withGroup(g, () => minutes === null ? { sleep_timer_s: null, sleep_timer_at: null } : { sleep_timer_s: minutes * 60, sleep_timer_at: now }),
      () => this.api.setSleepTimer(g, minutes), `sleep:${g}`);
  }

  setGroupVolume(g: string, volume: number) {
    const send = this.slider(`g:${g}`, (v) => this.api.setGroupVolume(g, v));
    void this.store.act(withGroup(g, () => ({ volume })), () => send(volume), `gvol:${g}`);
  }

  setSpeakerVolume(r: string, volume: number) {
    const send = this.slider(`r:${r}`, (v) => this.api.setSpeakerVolume(r, v));
    void this.store.act(withSpeaker(r, () => ({ volume })), () => send(volume), `rvol:${r}`);
  }

  /** Apply the group sheet; the selection follows the coordinator. */
  regroup(req: GroupRequest) {
    void this.store.act(regroupPatch(req.coordinatorId, req.memberIds),
      () => this.api.regroup(req.coordinatorId, req.memberIds), "group");
    this.store.select(req.coordinatorId);
  }

  /** True while a group change is in flight or awaiting the server's state; the group buttons wait for it. */
  groupPending(): boolean { return this.store.isPending("group"); }

  /** The tile's group button: link the speaker into the selected group, or unlink it. Resolves when the request settles. */
  async toggleGroup(speakerId: string): Promise<void> {
    const s = this.store.state;
    const selId = this.store.selectedGroupId;
    const sel = s && selId ? s.groups[selId] ?? null : null;
    const todo = s && sel && !this.groupPending() ? tileGroupAction(sel, speakerId, s) : null;
    if (!s || !sel || !todo) return;
    if (todo.kind === "link") return this.store.act(regroupPatch(todo.leadId, todo.memberIds),
      () => this.api.regroup(todo.leadId, todo.memberIds), "group");
    const lead = sel.coordinator_id === speakerId ? todo.keepId : sel.coordinator_id;
    const rest = sel.member_ids.filter((id) => id !== speakerId && id !== lead);
    const done = this.store.act(regroupPatch(lead, rest), () => this.api.ungroup(speakerId), "group");
    const keep = this.store.state?.speakers[todo.keepId]?.group_id; // the group the others stay in, as the patch shows it
    if (keep) this.store.select(keep);
    return done;
  }

  toggleMute(r: string) {
    const muted = !this.store.state?.speakers[r]?.muted;
    void this.store.act(withSpeaker(r, () => ({ muted })), () => this.api.setSpeakerMute(r, muted), `mute:${r}`);
  }

  /** Queue edits: the queue view updates its own list; here the current-track marker follows the edit, and
   *  calls go out one at a time per group, because each position assumes the previous edit already landed. */
  playFromQueue(g: string, position: number) {
    void this.store.act(withGroup(g, () => ({ queue_position: position })), () => this.api.playFromQueue(g, position), `qplay:${g}`);
  }
  removeFromQueue(g: string, position: number) {
    return this.queueEdit(g, (c) => (position < c ? c - 1 : c), () => this.api.removeFromQueue(g, position));
  }
  resumeQueue(g: string) {
    void this.store.act((s) => s, () => this.api.resumeQueue(g), `qplay:${g}`);
  }
  /** Remove what has played; the current song becomes position 0. */
  clearPlayed(g: string) {
    return this.queueEdit(g, () => 0, () => this.api.clearPlayed(g));
  }
  clearQueue(g: string) {
    return this.queueEdit(g, () => 0, () => this.api.clearQueue(g));
  }
  moveInQueue(g: string, from: number, to: number) {
    const follow = (c: number) => from === c ? to : from < c && to >= c ? c - 1 : from > c && to <= c ? c + 1 : c;
    return this.queueEdit(g, follow, () => this.api.moveInQueue(g, from, to));
  }

  /** Add a search result to a group's queue. Returns the toast text at once; a failure arrives as a WS error message. */
  playItem(g: string, item: MediaItem, mode: EnqueueMode, onError?: () => void): string {
    this.api.enqueue(g, item.uri, mode, item.metadata ?? undefined).catch((e) => this.refused(e, onError));
    return this.playedText(g, mode);
  }

  /** Play a provider item by ref; returns the toast text. */
  playRef(g: string, item: MusicItem, mode: EnqueueMode, onError?: () => void): string {
    this.api.playRef(g, item.ref, mode).catch((e) => this.refused(e, onError));
    return this.playedText(g, mode);
  }

  private playedText(g: string, mode: EnqueueMode) {
    return mode === "play_now" ? `Playing on ${this.group(g)?.name ?? "speakers"}` : mode === "next" ? "Playing next" : "Added to queue";
  }

  private queueEdit(g: string, follow: (current: number) => number, call: () => Promise<unknown>) {
    const run = (this.queueCalls.get(g) ?? Promise.resolve()).catch(() => {}).then(call);
    this.queueCalls.set(g, run);
    return this.store.act(withGroup(g, (x) => (x.queue_position == null ? {} : { queue_position: follow(x.queue_position) })),
      () => run, `qedit:${g}:${++this.edits}`);
  }
}
