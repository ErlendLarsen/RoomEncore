import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetPlaylist, recentPlaylists, rememberPlaylist } from "../src/recent-playlists";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("recent playlists", () => {
  it("keeps the last 5, newest first, without repeats", () => {
    for (const r of ["a", "b", "c", "a", "d", "e", "f"]) rememberPlaylist(r);
    expect(recentPlaylists()).toEqual(["f", "e", "d", "a", "c"]);
  });

  it("forgets one playlist and keeps the others", () => {
    for (const r of ["a", "b", "c"]) rememberPlaylist(r);
    forgetPlaylist("b");
    expect(recentPlaylists()).toEqual(["c", "a"]);
  });

  it("survives a storage that throws", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("denied"); });
    expect(() => rememberPlaylist("a")).not.toThrow();
    expect(recentPlaylists()).toEqual([]);
  });

  it("ignores junk in storage", () => {
    localStorage.setItem("roomencore.recentPlaylists", "{not json");
    expect(recentPlaylists()).toEqual([]);
  });
});
