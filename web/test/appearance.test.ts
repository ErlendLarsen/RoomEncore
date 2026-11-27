import { afterEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_KEY, loadAppearance, saveAppearance } from "../src/appearance";

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("appearance", () => {
  it("defaults to artwork", () => expect(loadAppearance()).toEqual({ background: "artwork" }));

  it("round-trips plain", () => {
    saveAppearance({ background: "plain" });
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({ background: "plain" });
    expect(loadAppearance()).toEqual({ background: "plain" });
  });

  it.each(['{"background":"dark"}', "null", '"plain"', "{bad json", '{"background":7}'])(
    "falls back to artwork for %s", (raw) => {
      localStorage.setItem(APPEARANCE_KEY, raw);
      expect(loadAppearance()).toEqual({ background: "artwork" });
    });

  it("keeps a valid background when unknown extra keys are stored", () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain","side":"radio"}');
    expect(loadAppearance().background).toBe("plain");
  });

  it("keeps defaults when storage throws", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("private"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("private"); });
    expect(loadAppearance()).toEqual({ background: "artwork" });
    expect(() => saveAppearance({ background: "plain" })).not.toThrow();
  });
});
