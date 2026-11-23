import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "../src/throttle";

describe("throttle", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
  afterEach(() => vi.useRealTimers());

  it("never overlaps sends", async () => {
    const started: Array<[number, number]> = [];
    const release: Array<() => void> = [];
    const send = (a: number) => new Promise<void>((res) => { started.push([a, Date.now()]); release.push(res); });
    const t = throttle(send, 100);
    void t(1);
    expect(started).toEqual([[1, 0]]);
    await vi.advanceTimersByTimeAsync(101);
    void t(2);
    await vi.advanceTimersByTimeAsync(500);
    expect(started.length).toBe(1); // first still in flight
    release[0]!();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(started.map((s) => s[0])).toEqual([1, 2]);
    expect(started[1]![1]).toBeGreaterThanOrEqual(100);
  });

  it("sends the latest value last", async () => {
    const sent: number[] = [];
    const t = throttle(async (a: number) => { sent.push(a); }, 100);
    void t(1); void t(2); void t(3);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toEqual([1, 3]);
  });
});
