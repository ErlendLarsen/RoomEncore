import { describe, expect, it } from "vitest";
import { ApiClient } from "../src/api";
import { MusicCache } from "../src/music";
import { fakeFetch } from "./fakes";

describe("music API", () => {
  it("encodes the whole ref into the children path", async () => {
    const f = fakeFetch([{ status: 200, body: { items: [], next: null } }]);
    await new ApiClient("http://h", "t", f.fn).children("apple:playlist:p.A b");
    expect(f.calls[0]!.url).toBe("http://h/api/v1/music/items/apple%3Aplaylist%3Ap.A%20b/children");
  });

  it("asks for a track's links and an artist's page by encoded ref", async () => {
    const f = fakeFetch([{ status: 200, body: {} }, { status: 200, body: {} }]);
    const api = new ApiClient("http://h", "t", f.fn);
    await api.links("spotify:track:spotify:track:T");
    await api.artist("spotify:artist:spotify:artist:A");
    expect(f.calls.map((c) => c.url)).toEqual([
      "http://h/api/v1/music/items/spotify%3Atrack%3Aspotify%3Atrack%3AT/links",
      "http://h/api/v1/music/artists/spotify%3Aartist%3Aspotify%3Aartist%3AA",
    ]);
  });

  it("passes the cursor to children", async () => {
    const f = fakeFetch([{ status: 200, body: { items: [], next: null } }]);
    await new ApiClient("http://h", "t", f.fn).children("fake:album:a", "50");
    expect(f.calls[0]!.url).toBe("http://h/api/v1/music/items/fake%3Aalbum%3Aa/children?cursor=50");
  });

  it("loads one provider's discover shelves", async () => {
    const shelves = [{ title: "Charts", provider: "spotify", items: [] }];
    const f = fakeFetch([{ status: 200, body: { shelves } }]);
    expect(await new ApiClient("http://h", "t", f.fn).discover("spotify")).toEqual(shelves);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/music/spotify/discover");
  });

  it("starts a radio on a group", async () => {
    const f = fakeFetch([{ status: 202, body: { accepted: true } }]);
    await new ApiClient("http://h", "t", f.fn).radio("G 1", "spotify:track:spotify:track:T");
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G%201/radio");
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ ref: "spotify:track:spotify:track:T" });
  });

  it("plays a ref with context and start", async () => {
    const f = fakeFetch([{ status: 202, body: { accepted: true } }]);
    await new ApiClient("http://h", "t", f.fn)
      .playRef("G 1", "fake:track:t2", "play_now", "fake:album:a", 1);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G%201/queue/items");
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual(
      { ref: "fake:track:t2", mode: "play_now", context: "fake:album:a", start: 1 });
  });

  it("leaves context and start out when not given", async () => {
    const f = fakeFetch([{ status: 202, body: { accepted: true } }]);
    await new ApiClient("http://h", "t", f.fn).playRef("G", "fake:track:t1", "end");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ ref: "fake:track:t1", mode: "end" });
  });

  it("searches all providers with kinds and limit", async () => {
    const f = fakeFetch([{ status: 200, body: { groups: [] } }]);
    const out = await new ApiClient("http://h", "t", f.fn)
      .searchAll("a b", { kinds: ["track", "album"], limit: 5 });
    expect(f.calls[0]!.url).toBe("http://h/api/v1/search?q=a%20b&kinds=track%2Calbum&limit=5");
    expect(out).toEqual([]);
  });

  it("adds refs to a provider playlist", async () => {
    const f = fakeFetch([{ status: 200, body: {} }]);
    await new ApiClient("http://h", "t", f.fn).addToMusicPlaylist("sonos:playlist:SQ:3", ["fake:track:t1"], 0);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/music/playlists/sonos%3Aplaylist%3ASQ%3A3/items");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ refs: ["fake:track:t1"], position: 0 });
  });

  it("removes entries with a DELETE body", async () => {
    const f = fakeFetch();
    await new ApiClient("http://h", "t", f.fn).removeFromPlaylist("fake:playlist:p", ["e1"]);
    expect(f.calls[0]!.init.method).toBe("DELETE");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ entries: ["e1"] });
  });
});

describe("MusicCache", () => {
  it("hits within five minutes and misses after", async () => {
    let now = 0;
    const cache = new MusicCache(() => now);
    let loads = 0;
    const load = async () => ++loads;
    expect(await cache.get("children:x", load)).toBe(1);
    now = 4 * 60_000;
    expect(await cache.get("children:x", load)).toBe(1);
    now = 5 * 60_000 + 1;
    expect(await cache.get("children:x", load)).toBe(2);
  });

  it("misses after invalidate, by prefix or all", async () => {
    const cache = new MusicCache(() => 0);
    let loads = 0;
    const load = async () => ++loads;
    await cache.get("children:a", load);
    await cache.get("library:b", load);
    cache.invalidate("children:");
    expect(await cache.get("children:a", load)).toBe(3);
    expect(await cache.get("library:b", load)).toBe(2);
    cache.invalidate();
    expect(await cache.get("library:b", load)).toBe(4);
  });

  it("does not keep a failed load", async () => {
    const cache = new MusicCache(() => 0);
    await expect(cache.get("k", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(await cache.get("k", async () => 7)).toBe(7);
  });
});
