import { HouseholdStore, type Group, type HouseholdState } from "@roomencore/client";

export function group(over: Partial<Group> = {}): Group {
  return {
    id: "LR", coordinator_id: "LR", member_ids: ["LR", "K"], name: "Living Room + Kitchen",
    playback: "playing", volume: 30, muted: false, position_s: 10, position_at: 1000, queue_position: 0,
    queue_version: 1, shuffle: false, repeat: "off",
    crossfade: false, sleep_timer_s: null, sleep_timer_at: null,
    track: { title: "Dreams", artist: "Fleetwood Mac", album: "Rumours", art_url: null, duration_s: 254, uri: "x", service: null },
    ...over,
  };
}

export function household(g: Group = group()): HouseholdState {
  const room = (id: string, name: string, volume: number) =>
    ({ id, name, model: "One", ip: "10.0.0.1", available: true, volume, muted: false, group_id: g.id, bass: 0, treble: 0, loudness: true, eq_supported: true });
  return { version: 1, rooms: { LR: room("LR", "Living Room", 38), K: room("K", "Kitchen", 24) }, groups: { [g.id]: g } };
}

/** A real store over a fixed state, with no socket. */
export async function storeWith(state: HouseholdState) {
  const store = new HouseholdStore({ getState: async () => state }, () => ({ start() {}, stop() {} }));
  await store.start();
  return store;
}

/** An API whose calls never resolve, recording what was called. */
export function hangingApi() {
  const calls: Array<[string, unknown[]]> = [];
  return {
    calls,
    api: new Proxy({}, { get: (_t, name) => (...args: unknown[]) => { calls.push([String(name), args]); return new Promise(() => {}); } }),
  };
}
