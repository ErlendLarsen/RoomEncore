import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, MusicItem, SearchGroup } from "@roomencore/client";
import { SearchModel } from "../src/search-model";
import { musicChoices } from "../src/views/item-menu";
import "../src/views/media-row";
import "../src/views/search-view";
import type { MediaRow } from "../src/views/media-row";
import type { SearchView } from "../src/views/search-view";

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "1", title: "Dreams", subtitle: "Fleetwood Mac", art_url: null, kind: "track", service: "Apple Music",
    uri: "u:1", metadata: null, queueable: true, ...over });
const music = (over: Partial<MusicItem> = {}): MusicItem =>
  ({ ref: "fake:track:t1", kind: "track", title: "Dreams", subtitle: "Fleetwood Mac", playable: true, browsable: false,
    editable: false, provider: "fake", ...over });
const group = (over: Partial<SearchGroup> = {}): SearchGroup =>
  ({ provider: "fake", name: "Fake Music", status: "ok", sections: { track: [music()] }, next: {}, ...over });

function deferredApi() {
  const calls: Array<{ q: string; kinds?: string[]; signal?: AbortSignal; resolve: (g: SearchGroup[]) => void }> = [];
  const api = { searchAll: (q: string, opts: { kinds?: string[] } = {}, signal?: AbortSignal) =>
    new Promise<SearchGroup[]>((resolve) => calls.push({ q, kinds: opts.kinds, signal, resolve })) };
  return { api, calls };
}

describe("SearchModel", () => {
  it("ra, rad, radi typed fast: one request, and it renders", async () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("ra"); vi.advanceTimersByTime(100);
    m.setQuery("rad"); vi.advanceTimersByTime(100);
    m.setQuery("radi"); vi.advanceTimersByTime(250);
    expect(calls.map((c) => c.q)).toEqual(["radi"]);
    calls[0]!.resolve([group({ sections: { track: [music({ title: "Radio" })] } })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.groups[0]!.sections.track![0]!.title).toBe("Radio");
    expect(m.loading).toBe(false);
  });

  it("only the newest answer renders; the old request is aborted", async () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("dr"); vi.advanceTimersByTime(250);
    m.setQuery("dre"); vi.advanceTimersByTime(250);
    expect(calls.map((c) => c.q)).toEqual(["dr", "dre"]);
    expect(calls[0]!.signal!.aborted).toBe(true);
    calls[1]!.resolve([group({ name: "dre" })]);
    await vi.advanceTimersByTimeAsync(0);
    calls[0]!.resolve([group({ name: "dr" })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.groups[0]!.name).toBe("dre");
  });

  it("waits 250 ms and ignores 1 character", () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("d"); vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(0);
    m.setQuery("dre"); vi.advanceTimersByTime(249);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(calls).toHaveLength(1);
  });

  it("a kind chip searches again at once with that kind", () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("dre"); vi.advanceTimersByTime(250);
    m.setKind("album");
    expect(calls.at(-1)!.kinds).toEqual(["album"]);
  });
});

describe("musicChoices", () => {
  it("offers Save only when the provider can save", () => {
    expect(musicChoices(music(), ["search"])).not.toContain("save");
    expect(musicChoices(music(), ["search", "save"])).toContain("save");
  });

  it("an item that can't play gets no play rows", () => {
    expect(musicChoices(music({ kind: "artist", playable: false, browsable: true }), ["save"])).toEqual(["save"]);
  });
});

async function row(it: MediaItem | MusicItem) {
  const el = document.createElement("re-media-row") as MediaRow;
  el.item = it;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const swipe = (el: MediaRow, dx: number) => {
  const r = el.shadowRoot!.querySelector(".row")!;
  const ev = (type: string, x: number) => r.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 0, button: 0, bubbles: true }));
  ev("pointerdown", 100); ev("pointermove", 100 + dx / 2); ev("pointermove", 100 + dx); ev("pointerup", 100 + dx);
};

describe("<re-media-row>", () => {
  it("a station has no swipe actions", async () => {
    const el = await row(item({ kind: "station", queueable: false }));
    const fired: string[] = [];
    for (const t of ["next", "end"]) el.addEventListener(t, () => fired.push(t));
    swipe(el, 120); swipe(el, -120);
    expect(fired).toEqual([]);
  });

  it("swipes right for next and left for end", async () => {
    const el = await row(item());
    const fired: string[] = [];
    for (const t of ["next", "end"]) el.addEventListener(t, () => fired.push(t));
    swipe(el, 120); swipe(el, -120);
    expect(fired).toEqual(["next", "end"]);
  });

  it("an album opens on tap instead of playing", async () => {
    const el = await row(item({ kind: "album" }));
    const fired: string[] = [];
    for (const t of ["open", "play"]) el.addEventListener(t, () => fired.push(t));
    el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect(fired).toEqual(["open"]);
  });

  it("a service playlist opens on tap; a Sonos playlist still plays", async () => {
    for (const [service, want] of [["Spotify", "open"], ["Sonos", "play"]] as const) {
      const el = await row(item({ kind: "playlist", service }));
      const fired: string[] = [];
      for (const t of ["open", "play"]) el.addEventListener(t, () => fired.push(t));
      el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
      expect(fired).toEqual([want]);
    }
  });

  it("a browsable music item opens; a playable music track plays and swipes", async () => {
    const album = await row(music({ kind: "album", browsable: true }));
    const opened: string[] = [];
    for (const t of ["open", "play"]) album.addEventListener(t, () => opened.push(t));
    album.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect(opened).toEqual(["open"]);
    const track = await row(music());
    const fired: string[] = [];
    for (const t of ["play", "next"]) track.addEventListener(t, () => fired.push(t));
    track.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    swipe(track, 120);
    expect(fired).toEqual(["play", "next"]);
  });

  it("a track plays on tap", async () => {
    const el = await row(item());
    let played = false;
    el.addEventListener("play", () => { played = true; });
    el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect(played).toBe(true);
  });
});

describe("<re-search>", () => {
  const view = async (groups: SearchGroup[], actions: unknown = null) => {
    const el = document.createElement("re-search") as SearchView;
    el.model = { groups, loading: false, failed: false, query: "dre", kind: "all" } as never;
    el.actions = actions as never;
    el.group = { id: "g1", name: "Kitchen" } as never;
    document.body.append(el);
    await el.updateComplete;
    return el;
  };

  it("a timed-out provider says so while another shows rows", async () => {
    const el = await view([group({ name: "Slow", status: "timeout", sections: {} }), group()]);
    const text = el.shadowRoot!.textContent!;
    expect(text).toContain("Timed out");
    expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(1);
  });

  it("needs_reconnect becomes a Link row that asks for the services sheet", async () => {
    const el = await view([group({ name: "Spotify", status: "needs_reconnect", sections: {} })]);
    let detail: unknown;
    el.addEventListener("link-service", (e) => { detail = (e as CustomEvent).detail; });
    el.shadowRoot!.querySelector<HTMLElement>("[data-link]")!.click();
    expect(detail).toEqual({ service: "Spotify" });
  });

  it("Play next sends mode next through playRef", async () => {
    const calls: unknown[][] = [];
    const actions = { playRef: (...a: unknown[]) => { calls.push(a); return "Playing next"; } };
    const el = await view([group()], actions);
    el.shadowRoot!.querySelector("re-media-row")!.dispatchEvent(new CustomEvent("next", { detail: music(), bubbles: true }));
    expect(calls[0]!.slice(0, 3)).toEqual(["g1", music(), "next"]);
  });
});

describe("SearchModel chips", () => {
  it("tells the view about a kind change at once, even with no query", () => {
    const { api } = deferredApi();
    let changes = 0;
    const m = new SearchModel(api, () => { changes++; });
    m.setKind("album");
    expect(changes).toBe(1);
    expect(m.kind).toBe("album");
  });

  it("notifies again when the request starts, not only when it lands", () => {
    vi.useFakeTimers();
    const { api } = deferredApi();
    let changes = 0;
    const m = new SearchModel(api, () => { changes++; });
    m.setQuery("dre"); vi.advanceTimersByTime(250);
    const before = changes;
    m.setKind("album");
    expect(changes).toBeGreaterThan(before);
    expect(m.loading).toBe(true);
  });
});

describe("Search service picker", () => {
  const prov = (id: string, over: Record<string, unknown> = {}) =>
    ({ id, name: id.toUpperCase(), status: "connected", capabilities: ["search"], library_kinds: [], ...over });

  function pickerApi(list: unknown[]) {
    const calls: Array<{ providers?: string[] }> = [];
    const api = {
      searchAll: (_q: string, opts: { providers?: string[] } = {}) => { calls.push({ providers: opts.providers }); return Promise.resolve([]); },
      providers: () => Promise.resolve(list as never),
    };
    return { api, calls };
  }

  it("lists connected providers that can search, and starts at all services", async () => {
    const { api } = pickerApi([prov("fake"), prov("spotify"), prov("radio", { capabilities: ["stations"] }),
      prov("apple", { status: "needs_reconnect" })]);
    const m = new SearchModel(api, () => {});
    await m.ready;
    expect(m.services.map((s) => s.id)).toEqual(["fake", "spotify"]);
    expect(m.provider).toBe("all");
  });

  it("a chosen service narrows the search to that provider; all services clears it", async () => {
    vi.useFakeTimers();
    const { api, calls } = pickerApi([prov("fake"), prov("spotify")]);
    const m = new SearchModel(api, () => {});
    m.setQuery("dre"); vi.advanceTimersByTime(250);
    expect(calls.at(-1)!.providers).toBeUndefined();
    m.setProvider("spotify");
    expect(calls.at(-1)!.providers).toEqual(["spotify"]);
    m.setProvider("all");
    expect(calls.at(-1)!.providers).toBeUndefined();
  });

  it("works without a providers call (no picker services)", () => {
    const { api } = deferredApi();
    const m = new SearchModel(api, () => {});
    expect(m.services).toEqual([]);
  });

  const viewWith = async (services: unknown[], provider = "all") => {
    const setProvider = vi.fn();
    const el = document.createElement("re-search") as SearchView;
    el.model = { groups: [], loading: false, failed: false, query: "", kind: "all", provider, services, setProvider } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, setProvider };
  };

  it("shows a service chip row when two or more services can search", async () => {
    const { el, setProvider } = await viewWith([prov("fake"), prov("spotify")], "spotify");
    const row = el.shadowRoot!.querySelector("[aria-label='Service']")!;
    const chips = [...row.querySelectorAll("button")];
    expect(chips.map((b) => b.textContent!.trim())).toEqual(["All services", "FAKE", "SPOTIFY"]);
    expect(chips[2]!.getAttribute("aria-pressed")).toBe("true");
    chips[1]!.click();
    expect(setProvider).toHaveBeenCalledWith("fake");
  });

  it("hides the row with one service", async () => {
    const { el } = await viewWith([prov("fake")]);
    expect(el.shadowRoot!.querySelector("[aria-label='Service']")).toBeNull();
  });
});

describe("search chips", () => {
  it("stay on one line each and don't shrink", async () => {
    const { SearchView } = await import("../src/views/search-view");
    const t = [SearchView.styles].flat(3).map((s) => (s as { cssText: string }).cssText).join(" ").replace(/\s+/g, " ");
    expect(t).toMatch(/\.chips button \{[^}]*flex: none;[^}]*white-space: nowrap;/);
  });
});

describe("SearchModel refresh", () => {
  it("asks for the services again, and falls back to all when the picked one is gone", async () => {
    let list = [{ id: "s303", name: "Cloud Tunes", status: "connected", capabilities: ["search"], library_kinds: [] }];
    const api = { providers: vi.fn(async () => list), searchAll: vi.fn(async () => []) };
    const m = new SearchModel(api as never, () => {});
    await m.ready;
    m.setProvider("s303");
    list = [];
    m.refresh();
    await new Promise((r) => setTimeout(r, 0));
    expect(m.services).toEqual([]);
    expect(m.provider).toBe("all");
  });
});

describe("folder rows and chips", () => {
  const folder = music({ ref: "fake:shelf:f", kind: "shelf", playable: false, browsable: true });

  it("a folder row has the ⋯ button", async () => {
    const row = document.createElement("re-media-row") as MediaRow;
    row.item = folder;
    document.body.append(row);
    await row.updateComplete;
    expect(row.shadowRoot!.querySelector(".more")).not.toBeNull();
    expect(musicChoices(folder, ["save"])).toEqual([]);
  });

  it("All shows 5 per section, a chip shows all; chips include Radio and Shows", async () => {
    const tracks = Array.from({ length: 7 }, (_, i) => music({ ref: `fake:track:${i}` }));
    const model = { query: "dre", kind: "all", provider: "all", services: [], loading: false, failed: false,
      groups: [group({ sections: { station: [music({ ref: "fake:station:s", kind: "station" })], track: tracks } })] };
    const el = document.createElement("re-search") as SearchView;
    el.model = model as never;
    document.body.append(el);
    await el.updateComplete;
    const rows = () => el.shadowRoot!.querySelectorAll("re-media-row").length;
    expect([...el.shadowRoot!.querySelectorAll('[aria-label="Show"] button')].map((b) => b.textContent!.trim()))
      .toEqual(["All", "Radio", "Shows", "Songs", "Albums", "Playlists"]);
    expect(rows()).toBe(6);
    model.kind = "track";
    el.rev = 1;
    await el.updateComplete;
    expect(rows()).toBe(8);
  });
});

describe("Show more", () => {
  const paged = () => group({ sections: { track: [music({ ref: "fake:track:a" })] }, next: { track: "10" } });
  const setup = async (more: (...a: unknown[]) => Promise<unknown>) => {
    const api = { searchAll: async () => [paged()], searchMore: more } as never;
    const m = new SearchModel(api, () => {}, 0);
    m.kind = "track"; m.query = "dre";
    m.groups = [paged()];
    return m;
  };

  it("appends the next page and keeps its cursor", async () => {
    const calls: unknown[][] = [];
    const m = await setup(async (...a) => {
      calls.push(a);
      return { items: [music({ ref: "fake:track:b" })], next: "20" };
    });
    await m.loadMore(m.groups[0]!);
    expect(calls).toEqual([["fake", "track", "dre", "10"]]);
    expect(m.groups[0]!.sections.track!.map((i) => i.ref)).toEqual(["fake:track:a", "fake:track:b"]);
    expect(m.groups[0]!.next.track).toBe("20");
  });

  it("drops the cursor on the last page and ignores a second tap while loading", async () => {
    let n = 0;
    const m = await setup(async () => { n++; return { items: [], next: null }; });
    await Promise.all([m.loadMore(m.groups[0]!), m.loadMore(m.groups[0]!)]);
    expect(n).toBe(1);
    expect(m.groups[0]!.next.track).toBeNull();
  });

  it("leaves the list alone when the request fails", async () => {
    const m = await setup(async () => { throw new Error("x"); });
    await m.loadMore(m.groups[0]!);
    expect(m.groups[0]!.sections.track).toHaveLength(1);
    expect(m.groups[0]!.next.track).toBe("10");
    expect(m.moreFailed).toBe(true);
  });

  it("the view offers it for one kind with a cursor, not under All", async () => {
    const m = await setup(async () => ({ items: [], next: null }));
    const view = document.createElement("re-search") as SearchView;
    view.model = m;
    document.body.append(view);
    await view.updateComplete;
    const btn = () => view.shadowRoot!.querySelector<HTMLButtonElement>("button.more");
    expect(btn()?.textContent).toContain("Show more");
    m.kind = "all"; view.requestUpdate(); await view.updateComplete;
    expect(btn()).toBeNull();
  });
});
