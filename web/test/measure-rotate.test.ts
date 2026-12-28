import { afterEach, describe, expect, it, vi } from "vitest";
import { watchHeight } from "../src/measure";

afterEach(() => vi.useRealTimers());

describe("watchHeight", () => {
  /** iOS reports the new window size before the layout has followed, so the first reading of a rotation can be wrong. */
  it("reads again once a resize has settled, and stops with the watcher", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    let px = 100;
    const stop = watchHeight(document.createElement("div"), host, "--dock-h", () => px);
    px = 0;
    window.dispatchEvent(new Event("resize"));
    px = 110;
    vi.advanceTimersByTime(600);
    expect(host.style.getPropertyValue("--dock-h")).toBe("110px");
    window.dispatchEvent(new Event("resize"));
    stop();
    px = 5;
    vi.advanceTimersByTime(600);
    expect(host.style.getPropertyValue("--dock-h")).toBe("110px");
  });
});
