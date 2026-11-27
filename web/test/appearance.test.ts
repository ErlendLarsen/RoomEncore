import { afterEach, describe, expect, it, vi } from "vitest";
import { APPEARANCE_KEY, loadAppearance, saveAppearance } from "../src/appearance";

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("appearance", () => {
  it("defaults to artwork", () => expect(loadAppearance()).toEqual({ background: "artwork", side: "favourites", queue: false }));

  it("round-trips plain", () => {
    saveAppearance({ background: "plain" });
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({ background: "plain", side: "favourites", queue: false });
    expect(loadAppearance()).toEqual({ background: "plain", side: "favourites", queue: false });
  });

  it.each(['{"background":"dark"}', "null", '"plain"', "{bad json", '{"background":7}'])(
    "falls back to artwork for %s", (raw) => {
      localStorage.setItem(APPEARANCE_KEY, raw);
      expect(loadAppearance()).toEqual({ background: "artwork", side: "favourites", queue: false });
    });

  it("keeps unknown stored keys on load", () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain","side":"radio"}');
    expect(loadAppearance()).toEqual({ background: "plain", side: "radio", queue: false });
  });

  it("resets an invalid background but keeps other keys", () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"bogus","side":"radio"}');
    expect(loadAppearance()).toEqual({ background: "artwork", side: "radio", queue: false });
  });

  it("round trip side", () => {
    saveAppearance({ side: "radio", queue: false });
    expect(loadAppearance().side).toBe("radio");
  });

  it("saving one key keeps the other", () => {
    saveAppearance({ side: "radio", queue: false });
    saveAppearance({ background: "plain" });
    expect(loadAppearance()).toEqual({ background: "plain", side: "radio", queue: false });
  });

  it("unknown side keeps background", () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain","side":"podcasts"}');
    expect(loadAppearance()).toEqual({ background: "plain", side: "favourites", queue: false });
  });

  it("old value without side", () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain"}');
    expect(loadAppearance()).toEqual({ background: "plain", side: "favourites", queue: false });
  });

  it("falls back to artwork for an array", () => {
    localStorage.setItem(APPEARANCE_KEY, "[1]");
    expect(loadAppearance()).toEqual({ background: "artwork", side: "favourites", queue: false });
  });

  it("keeps defaults when storage throws", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("private"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("private"); });
    expect(loadAppearance()).toEqual({ background: "artwork", side: "favourites", queue: false });
    expect(() => saveAppearance({ background: "plain" })).not.toThrow();
  });
});
