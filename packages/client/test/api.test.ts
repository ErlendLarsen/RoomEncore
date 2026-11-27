import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";
import { fakeFetch } from "./fakes";

describe("ApiClient", () => {
  it("sets a speaker volume with the bearer token", async () => {
    const f = fakeFetch();
    await new ApiClient("http://h:8584", "t", f.fn).setSpeakerVolume("R1", 30);
    expect(f.calls[0]!.url).toBe("http://h:8584/api/v1/speakers/R1/volume");
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(new Headers(f.calls[0]!.init.headers).get("authorization")).toBe("Bearer t");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ volume: 30 });
  });

  it("posts crossfade, sleep timer and speaker EQ", async () => {
    const f = fakeFetch();
    const api = new ApiClient("http://h", "t", f.fn);
    await api.setCrossfade("G", true);
    await api.setSleepTimer("G", null);
    await api.setSpeakerEq("R", { bass: -2, loudness: false });
    expect(f.calls.map((c) => [c.url, JSON.parse(String(c.init.body))])).toEqual([
      ["http://h/api/v1/groups/G/crossfade", { on: true }],
      ["http://h/api/v1/groups/G/sleep-timer", { minutes: null }],
      ["http://h/api/v1/speakers/R/eq", { bass: -2, loudness: false }],
    ]);
  });

  it("moves a queue item", async () => {
    const f = fakeFetch();
    await new ApiClient("http://h", "t", f.fn).moveInQueue("G", 5, 0);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G/queue/move");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ from_position: 5, to_position: 0 });
  });

  it("reads a queue page", async () => {
    const f = fakeFetch([{ status: 200, body: { items: [], total: 0, queue_version: 3 } }]);
    const page = await new ApiClient("http://h", "t", f.fn).getQueue("G", 100, 50);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G/queue?offset=100&limit=50");
    expect(page.queue_version).toBe(3);
  });

  it("maps 401 to an unauthorized ApiError", async () => {
    const f = fakeFetch([{ status: 401, body: { error: "unauthorized" } }]);
    await expect(new ApiClient("http://h", "bad", f.fn).getState()).rejects.toMatchObject(
      { status: 401, code: "unauthorized" });
  });

  it("maps 404 to ApiError with the server code", async () => {
    const f = fakeFetch([{ status: 404, body: { error: "not_found" } }]);
    const err = await new ApiClient("http://h", "t", f.fn).play("X").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: "not_found" });
  });

  describe("music and library", () => {
    const item = { id: "1", title: "T", subtitle: null, art_url: null, kind: "track",
                   service: "Apple Music", uri: "u", metadata: null, queueable: true };
    const api = (f: ReturnType<typeof fakeFetch>) => new ApiClient("http://h", "t", f.fn);

    it("searches with kinds, limit and an abort signal", async () => {
      const f = fakeFetch([{ status: 200, body: { sections: [{ service: "Apple Music", items: [item] }] } }]);
      const ac = new AbortController();
      const sections = await api(f).search("dreams", ["track"], undefined, ac.signal);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/music/search?q=dreams&kinds=track&limit=20");
      expect(f.calls[0]!.init.signal).toBe(ac.signal);
      expect(sections[0]!.items[0]!.id).toBe("1");
    });

    it("omits kinds by default and encodes the query", async () => {
      const f = fakeFetch([{ status: 200, body: { sections: [] } }]);
      await api(f).search("a b&c");
      expect(f.calls[0]!.url).toBe("http://h/api/v1/music/search?q=a%20b%26c&limit=20");
    });

    it("reads an album, encoding the service", async () => {
      const f = fakeFetch([{ status: 200, body: { album: item, tracks: [item] } }]);
      const r = await api(f).album("Apple Music", "594061854");
      expect(f.calls[0]!.url).toBe("http://h/api/v1/music/albums/Apple%20Music/594061854");
      expect(r.tracks).toHaveLength(1);
    });

    it("lists and links services", async () => {
      const f = fakeFetch([
        { status: 200, body: [{ name: "Apple Music", kind: "catalogue", linked: true }] },
        { status: 200, body: { url: "https://x" } },
        { status: 200, body: { linked: true } },
      ]);
      const c = api(f);
      expect((await c.musicServices())[0]!.name).toBe("Apple Music");
      expect(await c.beginLink("Spotify Free")).toBe("https://x");
      await c.completeLink("Spotify Free");
      expect(f.calls[1]!.url).toBe("http://h/api/v1/music/services/Spotify%20Free/link");
      expect(f.calls[1]!.init.method).toBe("POST");
      expect(f.calls[2]!.url).toBe("http://h/api/v1/music/services/Spotify%20Free/link/complete");
    });

    it("unwraps favourites and playlists", async () => {
      const f = fakeFetch([{ status: 200, body: { items: [item] } }, { status: 200, body: { items: [] } }]);
      const c = api(f);
      expect(await c.favorites()).toEqual([item]);
      expect(await c.playlists()).toEqual([]);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/library/favorites");
      expect(f.calls[1]!.url).toBe("http://h/api/v1/library/playlists");
    });

    it("pages playlist items", async () => {
      const f = fakeFetch([{ status: 200, body: { items: [item], total: 9 } }]);
      const r = await api(f).playlistItems("SQ:3", 10, 5);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/library/playlists/SQ%3A3/items?offset=10&limit=5");
      expect(r.total).toBe(9);
    });

    it("creates a playlist and returns its id", async () => {
      const f = fakeFetch([{ status: 201, body: { id: "SQ:7" } }]);
      expect(await api(f).createPlaylist("Mix")).toBe("SQ:7");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ title: "Mix" });
    });

    it("adds to a playlist from a queue position or a uri", async () => {
      const f = fakeFetch();
      const c = api(f);
      await c.addToPlaylist("SQ:3", { group_id: "G", queue_position: 4 });
      await c.addToPlaylist("SQ:3", { uri: "u", metadata: "m" });
      expect(f.calls[0]!.url).toBe("http://h/api/v1/library/playlists/SQ%3A3/items");
      expect(f.calls[0]!.init.method).toBe("POST");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ group_id: "G", queue_position: 4 });
      expect(JSON.parse(String(f.calls[1]!.init.body))).toEqual({ uri: "u", metadata: "m" });
    });
  });

  describe("scenes", () => {
    const draft = {
      name: "Morning", speakers: [{ speaker_id: "R1", volume: 20 }], coordinator_speaker_id: "R1",
      source: null, shuffle: false, repeat: "off" as const,
    };
    const scene = { id: "s/1", ...draft };

    it("lists scenes", async () => {
      const f = fakeFetch([{ status: 200, body: [scene] }]);
      expect(await new ApiClient("http://h", "t", f.fn).scenes()).toEqual([scene]);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/scenes");
      expect(f.calls[0]!.init.method).toBe("GET");
    });

    it("creates a scene", async () => {
      const f = fakeFetch([{ status: 201, body: scene }]);
      expect(await new ApiClient("http://h", "t", f.fn).createScene(draft)).toEqual(scene);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/scenes");
      expect(f.calls[0]!.init.method).toBe("POST");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual(draft);
    });

    it("updates a scene, encoding the id", async () => {
      const f = fakeFetch([{ status: 200, body: scene }]);
      await new ApiClient("http://h", "t", f.fn).updateScene("s/1", draft);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/scenes/s%2F1");
      expect(f.calls[0]!.init.method).toBe("PUT");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual(draft);
    });

    it("deletes a scene", async () => {
      const f = fakeFetch([{ status: 204 }]);
      await new ApiClient("http://h", "t", f.fn).deleteScene("s/1");
      expect(f.calls[0]!.url).toBe("http://h/api/v1/scenes/s%2F1");
      expect(f.calls[0]!.init.method).toBe("DELETE");
    });

    it("plays a scene", async () => {
      const f = fakeFetch([{ status: 202, body: { accepted: true } }]);
      await new ApiClient("http://h", "t", f.fn).playScene("s/1");
      expect(f.calls[0]!.url).toBe("http://h/api/v1/scenes/s%2F1/play");
      expect(f.calls[0]!.init.method).toBe("POST");
    });
  });
  describe("history", () => {
    it("reads recent plays, omitting unset params", async () => {
      const f = fakeFetch([{ status: 200, body: { items: [] } }, { status: 200, body: { items: [] } }]);
      const c = new ApiClient("http://h", "t", f.fn);
      await c.recent();
      await c.recent({ limit: 5, speakerId: "R 1" });
      expect(f.calls[0]!.url).toBe("http://h/api/v1/history/recent");
      expect(f.calls[0]!.init.method).toBe("GET");
      expect(f.calls[1]!.url).toBe("http://h/api/v1/history/recent?limit=5&speaker_id=R+1");
    });

    it("reads suggestions", async () => {
      const f = fakeFetch([{ status: 200, body: { items: [] } }]);
      await new ApiClient("http://h", "t", f.fn).suggestions({ speakerId: "R1" });
      expect(f.calls[0]!.url).toBe("http://h/api/v1/suggestions?speaker_id=R1");
    });

    it("clears history", async () => {
      const f = fakeFetch();
      await new ApiClient("http://h", "t", f.fn).clearHistory();
      expect(f.calls[0]!.url).toBe("http://h/api/v1/history");
      expect(f.calls[0]!.init.method).toBe("DELETE");
    });

    it("toggles history and returns settings", async () => {
      const f = fakeFetch([{ status: 200, body: { location: null, country: null, history_enabled: false } }]);
      const s = await new ApiClient("http://h", "t", f.fn).setHistoryEnabled(false);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/settings/history");
      expect(f.calls[0]!.init.method).toBe("PUT");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ enabled: false });
      expect(s.history_enabled).toBe(false);
    });

    it("reads, saves and resets the Home layout", async () => {
      const layout = { sections: [{ kind: "recent", provider: "apple" }], custom: true, options: [] };
      const f = fakeFetch([{ status: 200, body: layout }, { status: 200, body: layout }, { status: 200, body: layout }]);
      const api = new ApiClient("http://h", "t", f.fn);
      expect((await api.homeLayout()).custom).toBe(true);
      await api.setHomeLayout([{ kind: "recent", provider: "apple" }]);
      await api.resetHomeLayout();
      expect(f.calls.map((c) => [c.init.method ?? "GET", c.url])).toEqual([
        ["GET", "http://h/api/v1/settings/home"], ["PUT", "http://h/api/v1/settings/home"],
        ["DELETE", "http://h/api/v1/settings/home"]]);
      expect(JSON.parse(String(f.calls[1]!.init.body))).toEqual({ sections: [{ kind: "recent", provider: "apple" }] });
    });

    it("sets away mode and returns settings", async () => {
      const f = fakeFetch([{ status: 200, body: { location: null, country: null, history_enabled: true, away_mode: true } }]);
      const s = await new ApiClient("http://h", "t", f.fn).setAwayMode(true);
      expect(f.calls[0]!.url).toBe("http://h/api/v1/settings/away");
      expect(f.calls[0]!.init.method).toBe("PUT");
      expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ enabled: true });
      expect(s.away_mode).toBe(true);
    });
  });
});
