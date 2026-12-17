import { beforeEach, describe, expect, it } from "vitest";
import { hasQueuePref, loadAppearance, saveAppearance } from "../src/appearance";

describe("queue preference", () => {
  beforeEach(() => localStorage.clear());

  it("knows whether the user ever chose, so a two-screen device can default the queue open", () => {
    expect(hasQueuePref()).toBe(false);
    saveAppearance({ ...loadAppearance(), queue: false });
    expect(hasQueuePref()).toBe(true);
  });
});
