import { afterEach, describe, expect, it, vi } from "vitest";
import { Actions } from "../src/actions";
import { group, hangingApi, household, storeWith } from "./fixtures";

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
    for (let v = 1; v <= 20; v++) { a.setGroupVolume("LR", v); vi.advanceTimersByTime(20); } // 400 ms of dragging
    expect(store.state!.groups.LR!.volume).toBe(20); // the UI follows the finger at once
    vi.advanceTimersByTime(200);
    expect(sent.length).toBeLessThanOrEqual(4);
    expect(sent.at(-1)).toBe(20);
  });
});
