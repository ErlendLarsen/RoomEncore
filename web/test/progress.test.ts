import { describe, expect, it } from "vitest";
import { progressAt } from "../src/progress";
import { group } from "./fixtures";

describe("progressAt", () => {
  it("advances with time while playing", () => {
    expect(progressAt(group({ position_s: 10, position_at: 1000 }), 1_005_000)).toBe(15);
  });
  it("caps at the track duration", () => {
    expect(progressAt(group({ position_s: 250, position_at: 1000 }), 1_100_000)).toBe(254);
  });
  it("doesn't advance while paused", () => {
    expect(progressAt(group({ playback: "paused", position_s: 10, position_at: 1000 }), 1_005_000)).toBe(10);
  });
  it("returns position_s when position_at is missing", () => {
    expect(progressAt(group({ position_s: 42, position_at: null }), 1_005_000)).toBe(42);
  });
  it("is null with no position", () => {
    expect(progressAt(group({ position_s: null }), 1_005_000)).toBeNull();
  });
});
