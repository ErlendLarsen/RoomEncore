import { afterEach, describe, expect, it, vi } from "vitest";
import { Actions } from "../src/actions";
import { group, hangingApi, household, multiHousehold, storeWith } from "./fixtures";

afterEach(() => vi.useRealTimers());

describe("Actions", () => {
  it("flips play/pause before the API resolves", async () => {
    const store = await storeWith(household());
    const { api, calls } = hangingApi();
    new Actions(store, api as never).togglePlay("LR");
    expect(store.state!.groups.LR!.playback).toBe("paused");
    expect(calls).toEqual([["pause", ["LR"]]]);
  });

  it("cycles repeat off → all → one → off", async () => {
    const store = await storeWith(household(group({ repeat: "off" })));
    const { api, calls } = hangingApi();
    const a = new Actions(store, api as never);
    a.cycleRepeat("LR"); a.cycleRepeat("LR"); a.cycleRepeat("LR");
    expect(calls.map(([, args]) => (args[1] as { repeat: string }).repeat)).toEqual(["all", "one", "off"]);
    expect(store.state!.groups.LR!.repeat).toBe("off");
  });

  it("sends a volume drag at most once per 150 ms, always ending on the final value", async () => {
    vi.useFakeTimers();
    const store = await storeWith(household());
    const sent: number[] = [];
    const api = { setGroupVolume: (_g: string, v: number) => { sent.push(v); return Promise.resolve(); } };
    const a = new Actions(store, api as never);
    for (let v = 1; v <= 20; v++) { a.setGroupVolume("LR", v); await vi.advanceTimersByTimeAsync(20); } // 400 ms of dragging
    expect(store.state!.groups.LR!.volume).toBe(20); // the UI follows the finger at once
    await vi.advanceTimersByTimeAsync(200);
    expect(sent.length).toBeLessThanOrEqual(4);
    expect(sent.at(-1)).toBe(20);
  });

  it("keeps the current track marked after removing or moving around it", async () => {
    const store = await storeWith(household(group({ queue_position: 10 })));
    const { api } = hangingApi();
    const a = new Actions(store, api as never);
    void a.removeFromQueue("LR", 3);
    expect(store.state!.groups.LR!.queue_position).toBe(9);
    void a.moveInQueue("LR", 15, 0); // Move to top from after the current track
    expect(store.state!.groups.LR!.queue_position).toBe(10);
    void a.moveInQueue("LR", 10, 2); // the current track itself
    expect(store.state!.groups.LR!.queue_position).toBe(2);
  });

  it("sends queue edits one at a time, in order", async () => {
    const store = await storeWith(household());
    const sent: number[] = [];
    let release!: () => void;
    const api = { removeFromQueue: (_g: string, p: number) => { sent.push(p); return new Promise<void>((r) => { release = r; }); } };
    const a = new Actions(store, api as never);
    void a.removeFromQueue("LR", 5);
    void a.removeFromQueue("LR", 5);
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([5]); // the second waits for the first
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([5, 5]);
  });
});

describe("Actions.playItem", () => {
  const item = { id: "1", title: "T", subtitle: null, art_url: null, kind: "track" as const, service: "S", uri: "u:1", metadata: "<m/>", queueable: true };

  it("enqueues with metadata and returns the toast text at once", async () => {
    const store = await storeWith(household());
    const { api, calls } = hangingApi();
    const a = new Actions(store, api as never);
    expect(a.playItem("LR", item, "next")).toBe("Playing next");
    expect(calls).toEqual([["enqueue", ["LR", "u:1", "next", "<m/>"]]]);
    expect(a.playItem("LR", { ...item, metadata: null }, "end")).toBe("Added to queue");
    expect(calls[1]![1]).toEqual(["LR", "u:1", "end", undefined]);
    expect(a.playItem("LR", item, "play_now")).toBe("Playing on Living Room + Kitchen");
  });

  it("tells the caller when the request is rejected", async () => {
    const store = await storeWith(household());
    const api = { enqueue: () => Promise.reject(new Error("401")) };
    const onError = vi.fn();
    expect(new Actions(store, api as never).playItem("LR", item, "end", onError)).toBe("Added to queue");
    await Promise.resolve(); await Promise.resolve();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("says to sign in again, instead of the caller's message, when the service's link is gone", async () => {
    const store = await storeWith(household());
    const api = { playRef: () => Promise.reject(Object.assign(new Error("409"), { code: "provider_auth_expired" })) };
    const say = vi.fn(); const onError = vi.fn();
    new Actions(store, api as never, say).playRef("LR", { ref: "s1:track:1" } as never, "end", onError);
    await Promise.resolve(); await Promise.resolve();
    expect(say).toHaveBeenCalledWith("Sign in to that service again in Music accounts");
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps both EQ fields optimistic when two change quickly", async () => {
    const store = await storeWith(household());
    const { api } = hangingApi();
    const a = new Actions(store, api as never);
    const speaker = Object.keys(store.state!.speakers)[0]!;
    a.setSpeakerEq(speaker, { bass: 4 });
    a.setSpeakerEq(speaker, { treble: -3 });
    expect(store.state!.speakers[speaker]!.bass).toBe(4);
    expect(store.state!.speakers[speaker]!.treble).toBe(-3);
  });
});

describe("Actions.toggleGroup", () => {
  it("toggleGroup links a speaker into the selected group, keeping its lead", async () => {
    const store = await storeWith(multiHousehold());
    store.select("g2");
    const { api, calls } = hangingApi();
    new Actions(store, api as never).toggleGroup("r3");
    expect(calls).toEqual([["regroup", ["r2", ["r3"]]]]);
    const st = store.state!;
    expect(st.groups[st.speakers.r3!.group_id]!.member_ids).toEqual(["r2", "r3"]);
  });

  it("toggleGroup unlinks a speaker and selects the group that keeps the others", async () => {
    const store = await storeWith(household());
    store.select("LR");
    const { api, calls } = hangingApi();
    new Actions(store, api as never).toggleGroup("LR"); // the lead leaves
    expect(calls).toEqual([["ungroup", ["LR"]]]);
    const st = store.state!;
    expect(st.groups[st.speakers.K!.group_id]!.member_ids).toEqual(["K"]);
    expect(store.selectedGroupId).toBe(st.speakers.K!.group_id);
    expect(st.speakers.LR!.group_id).toBe("LR");
  });

  it("toggleGroup does nothing for a group of one", async () => {
    const store = await storeWith(multiHousehold());
    store.select("g2");
    const { api, calls } = hangingApi();
    new Actions(store, api as never).toggleGroup("r2");
    expect(calls).toEqual([]);
  });

  it("stays pending after the request resolves, until the server state or settle timeout", async () => {
    vi.useFakeTimers();
    const store = await storeWith(multiHousehold());
    store.select("g2");
    const calls: string[] = [];
    const api = { regroup: (...a: unknown[]) => { calls.push(`regroup ${a[0]}`); return Promise.resolve(); } };
    const a = new Actions(store, api as never);
    await a.toggleGroup("r3");
    expect(a.groupPending()).toBe(true);
    await a.toggleGroup("r3"); // ignored while pending
    expect(calls).toEqual(["regroup r2"]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(a.groupPending()).toBe(false);
  });
});
