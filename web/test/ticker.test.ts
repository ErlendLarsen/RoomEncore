import { afterEach, describe, expect, it, vi } from "vitest";
import { Ticker } from "../src/ticker";

afterEach(() => vi.useRealTimers());

function host() {
  let ctl: { hostConnected?(): void; hostDisconnected?(): void } = {};
  const h = { updates: 0, addController: (c: typeof ctl) => { ctl = c; }, requestUpdate() { h.updates++; } };
  return { h, ctl: () => ctl };
}

describe("Ticker", () => {
  it("only redraws while progress can move", () => {
    vi.useFakeTimers();
    let active = false;
    const { h, ctl } = host();
    new Ticker(h as never, () => active);
    ctl().hostConnected!();
    vi.advanceTimersByTime(3000);
    expect(h.updates).toBe(0);
    active = true;
    vi.advanceTimersByTime(2000);
    expect(h.updates).toBe(2);
    ctl().hostDisconnected!();
    vi.advanceTimersByTime(2000);
    expect(h.updates).toBe(2);
  });
});
