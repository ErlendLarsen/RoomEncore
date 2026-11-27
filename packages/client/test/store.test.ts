import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api";
import type { SocketStatus } from "../src/socket";
import { HouseholdStore, type StoreEvent } from "../src/store";
import type { Group, HouseholdState, ServerMessage } from "../src/types";

function group(id: string, members: string[], extra: Partial<Group> = {}): Group {
  return {
    id, coordinator_id: id, member_ids: members, name: id, playback: "stopped", volume: 20,
    muted: false, track: null, position_s: null, position_at: null, queue_position: null,
    queue_version: 0, shuffle: false, repeat: "off", crossfade: false, sleep_timer_s: null, sleep_timer_at: null, ...extra,
  };
}
function household(groups: Group[], version = 1): HouseholdState {
  const speakers: HouseholdState["speakers"] = {};
  for (const g of groups) for (const m of g.member_ids) {
    speakers[m] = { id: m, name: m, model: "", ip: "", available: true, volume: 20, muted: false,
                 group_id: g.id, bass: 0, treble: 0, loudness: true, eq_supported: true };
  }
  return { version, speakers, groups: Object.fromEntries(groups.map((g) => [g.id, g])) };
}

function setup(initial = household([group("A", ["A"]), group("B", ["B"])])) {
  let onMessage!: (m: ServerMessage) => void;
  let onStatus!: (s: SocketStatus) => void;
  const api = { getState: vi.fn(async () => initial) };
  const store = new HouseholdStore(api, (m, s) => {
    onMessage = m; onStatus = s;
    return { start: vi.fn(), stop: vi.fn() };
  });
  const events: StoreEvent[] = [];
  store.subscribe((e) => events.push(e));
  return { store, api, events, push: (m: ServerMessage) => onMessage(m),
           status: (s: SocketStatus) => onStatus(s) };
}
const tick = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const vol = (s: HouseholdState | null) => s!.groups["A"]!.volume;
const withVol = (v: number) => (s: HouseholdState) =>
  ({ ...s, groups: { ...s.groups, A: { ...s.groups["A"]!, volume: v } } });

describe("HouseholdStore", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("loads state on start and selects a group", async () => {
    const { store } = setup();
    await store.start();
    expect(store.state?.groups["A"]).toBeDefined();
    expect(store.selectedGroupId).toBe("A");
  });

  it("shows an optimistic patch before the call resolves", async () => {
    const { store } = setup(); await store.start();
    store.act(withVol(55), () => new Promise(() => {}), "volume:A");
    expect(vol(store.state)).toBe(55);
  });

  it("lets the server state win once the call settles and state arrives", async () => {
    const { store, push } = setup(); await store.start();
    let resolve!: () => void;
    const done = store.act(withVol(55), () => new Promise<void>((r) => { resolve = r; }), "volume:A");
    resolve(); await done;
    expect(vol(store.state)).toBe(55); // held until the server confirms
    push({ type: "state", state: household([group("A", ["A"], { volume: 40 }), group("B", ["B"])], 2) });
    expect(vol(store.state)).toBe(40);
  });

  it("drops a settled overlay after 1 s even without a state message", async () => {
    const { store } = setup(); await store.start();
    await store.act(withVol(55), async () => {}, "volume:A");
    vi.advanceTimersByTime(1000);
    expect(vol(store.state)).toBe(20);
  });

  it("rolls back and emits an error when the call fails", async () => {
    const { store, events } = setup(); await store.start();
    await store.act(withVol(55), async () => { throw new ApiError(502, "speaker_error"); }, "volume:A");
    expect(vol(store.state)).toBe(20);
    expect(events.some((e) => e.type === "error")).toBe(true);
  });

  it("replaces an older overlay with the same key", async () => {
    const { store } = setup(); await store.start();
    store.act(withVol(30), () => new Promise(() => {}), "volume:A");
    store.act(withVol(60), () => new Promise(() => {}), "volume:A");
    expect(vol(store.state)).toBe(60);
  });

  it("follows the selected speaker when its group disappears", async () => {
    const { store, push } = setup(); await store.start();
    store.select("A");
    push({ type: "state", state: household([group("B", ["B", "A"])], 2) });
    expect(store.selectedGroupId).toBe("B");
  });

  it("selects nothing when there are no groups", async () => {
    const { store, push } = setup(); await store.start();
    push({ type: "state", state: household([], 2) });
    expect(store.selectedGroupId).toBeNull();
  });

  it("refetches state when the socket reopens", async () => {
    const { store, api, status } = setup(); await store.start();
    status("closed"); status("open"); await tick();
    expect(api.getState).toHaveBeenCalledTimes(2);
  });

  it("rest refetch does not overwrite newer ws state", async () => {
    const { store, api, push, status } = setup(); await store.start();
    let resolve!: (s: HouseholdState) => void;
    api.getState.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    status("closed"); status("open");
    push({ type: "state", state: household([group("A", ["A"], { volume: 70 }), group("B", ["B"])], 3) });
    resolve(household([group("A", ["A"], { volume: 10 }), group("B", ["B"])], 2)); await tick();
    expect(vol(store.state)).toBe(70);
  });

  it("failed regroup falls back to an existing group", async () => {
    const { store } = setup(); await store.start();
    const addX = (s: HouseholdState) => ({ ...s, groups: { ...s.groups, X: group("X", ["X"]) } });
    const done = store.act(addX, async () => { throw new ApiError(502, "speaker_error"); }, "group:X");
    store.select("X");
    await done;
    expect(Object.keys(store.state!.groups)).toContain(store.selectedGroupId);
  });

  it("emits auth_required once on an unauthorized socket", async () => {
    const { store, events, status } = setup(); await store.start();
    status("unauthorized"); status("unauthorized");
    expect(events.filter((e) => e.type === "auth_required")).toHaveLength(1);
  });

  it("emits auth_required when the initial load is unauthorized", async () => {
    const { store, api, events } = setup();
    api.getState.mockRejectedValueOnce(new ApiError(401, "unauthorized"));
    await store.start();
    expect(events.some((e) => e.type === "auth_required")).toBe(true);
  });

  it("emits auth_required again after a restart", async () => {
    const { store, events, status } = setup(); await store.start();
    status("unauthorized");
    await store.start();
    status("unauthorized");
    expect(events.filter((e) => e.type === "auth_required")).toHaveLength(2);
  });

  it("forwards queue_changed", async () => {
    const { store, events, push } = setup(); await store.start();
    push({ type: "queue_changed", group_id: "A", queue_version: 4 });
    expect(events).toContainEqual({ type: "queue_changed", group_id: "A", queue_version: 4 });
  });

  it("forwards party_changed", async () => {
    const { store, events, push } = setup(); await store.start();
    push({ type: "party_changed" });
    expect(events).toContainEqual({ type: "party_changed" });
  });

  it("forwards scenes_changed", async () => {
    const { store, events, push } = setup(); await store.start();
    push({ type: "scenes_changed" });
    expect(events).toContainEqual({ type: "scenes_changed" });
  });

  it.each([
    { type: "music_accounts_changed" },
    { type: "playlist_changed", ref: "apple:playlist:p1" },
    { type: "notice", code: "spotify_fallback" },
  ])("forwards music event $type", async (m) => {
    const { store, events, push } = setup(); await store.start();
    push(m as never);
    expect(events).toContainEqual(m);
  });
});
