import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Group, type MediaItem, type MusicService } from "@roomencore/client";
import "../src/views/library-view";
import "../src/views/playlist-view";
import "../src/views/services-sheet";
import type { LibraryView } from "../src/views/library-view";
import type { PlaylistView } from "../src/views/playlist-view";
import type { ServicesSheet } from "../src/views/services-sheet";
import type { MediaRow } from "../src/views/media-row";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";

const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "i1", title: "Item", subtitle: null, art_url: null, kind: "favorite", service: "Sonos", uri: "u:1", metadata: "<DIDL/>", queueable: true, ...over });
const group = { id: "g1", name: "Kitchen" } as Group;
const flush = async (el: { updateComplete: Promise<boolean> }) => { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };

let observers: Array<() => void> = [];
beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) { observers.push(() => cb([{ isIntersecting: true }])); }
    observe() {} disconnect() {} unobserve() {}
  });
  localStorage.clear();
});
afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

async function library(api: Record<string, unknown>) {
  const playItem = vi.fn(() => "toast text");
  const el = document.createElement("re-library") as LibraryView;
  el.api = api as never; el.actions = { playItem } as never; el.group = group;
  const events: Array<[string, unknown]> = [];
  for (const n of ["toast", "open", "services", "new-playlist"]) el.addEventListener(n, (e) => events.push([n, (e as CustomEvent).detail]));
  document.body.append(el);
  await flush(el);
  return { el, playItem, events };
}
const rows = (el: LibraryView) => [...el.shadowRoot!.querySelectorAll<MediaRow>("re-media-row")];

describe("<re-library>", () => {
  const station = item({ id: "s1", title: "Radio", kind: "station", queueable: false });
  const fav = item({ id: "f1", title: "Fave" });
  const pl = item({ id: "p1", title: "Mix", kind: "playlist", service: "Spotify", uri: "pl:1" });

  it("lists favourites; a station row has no swipe actions; tap plays now", async () => {
    const api = { favorites: vi.fn(async () => [fav, station]), playlists: vi.fn(async () => [pl]) };
    const { el, playItem, events } = await library(api);
    expect(rows(el)).toHaveLength(2);
    const r = rows(el)[1]!;
    const row = r.shadowRoot!.querySelector<HTMLElement>(".row")!;
    row.dispatchEvent(new PointerEvent("pointerdown", { clientX: 0, clientY: 0, button: 0 }));
    row.dispatchEvent(new PointerEvent("pointermove", { clientX: 120, clientY: 0 }));
    expect(r.shadowRoot!.querySelector<HTMLElement>(".under")!.dataset.dir).toBeUndefined();
    rows(el)[0]!.dispatchEvent(new CustomEvent("play", { detail: fav, bubbles: true, composed: true }));
    expect(playItem).toHaveBeenCalledWith("g1", fav, "play_now", expect.any(Function));
    expect(events).toContainEqual(["toast", "toast text"]);
    expect(api.playlists).not.toHaveBeenCalled();
  });

  it("Playlists segment loads playlists, remembers the choice, and the chevron opens the playlist", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => [pl]) };
    const { el, events } = await library(api);
    const seg = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips .chip")];
    seg[1]!.click(); await flush(el);
    expect(localStorage.getItem("roomencore.library.seg")).toBe("playlists");
    expect(rows(el).map((r) => r.item.title)).toEqual(["Mix"]);
    el.shadowRoot!.querySelector<HTMLButtonElement>(".chev")!.click();
    expect(events).toContainEqual(["open", pl]);
    document.body.innerHTML = "";
    const again = await library(api);
    expect(again.el.shadowRoot!.querySelector(".chips [aria-pressed=true]")!.textContent).toContain("Playlists");
  });

  it("the Music services row asks the owner to open the sheet", async () => {
    const { el, events } = await library({ favorites: async () => [], playlists: async () => [] });
    el.shadowRoot!.querySelector<HTMLButtonElement>(".services")!.click();
    expect(events.map((e) => e[0])).toContain("services");
  });

  it("lists a tab per connected library provider from providers(), loading its library_kinds", async () => {
    const prov = (id: string, name: string, status: string, caps: string[], kinds: string[]) =>
      ({ id, name, status, capabilities: caps, library_kinds: kinds });
    const mItem = { ref: "spotify:playlist:p1", kind: "playlist", title: "Mine", playable: true, browsable: true, editable: true, provider: "spotify" };
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
      providers: vi.fn(async () => [prov("spotify", "Spotify", "connected", ["search", "library"], ["playlists", "albums"]),
        prov("apple", "Apple Music", "not_connected", ["library"], ["playlists"]),
        prov("tunein", "TuneIn", "connected", ["search"], [])]),
      library: vi.fn(async () => ({ items: [mItem], next: null })) };
    const { el, events } = await library(api);
    const tabs = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    expect(tabs.map((b) => b.textContent!.trim())).toEqual(["All", "Spotify"]);
    tabs[1]!.click(); await flush(el);
    const segs = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips .chip")].map((b) => b.textContent!.trim());
    expect(segs).toEqual(["Playlists", "Albums"]);
    expect(api.library).toHaveBeenCalledWith("spotify", "playlists");
    rows(el)[0]!.dispatchEvent(new CustomEvent("open", { detail: mItem, bubbles: true, composed: true }));
    expect(events).toContainEqual(["open", mItem]);
  });

  it("labels Spotify's saved tracks Liked songs", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
      providers: vi.fn(async () => [{ id: "spotify", name: "Spotify", status: "connected", capabilities: ["library", "search"],
        library_kinds: ["playlists", "albums", "tracks"] }]),
      library: vi.fn(async () => ({ items: [], next: null })) };
    const { el } = await library(api);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    const segs = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips .chip")].map((b) => b.textContent!.trim());
    expect(segs).toEqual(["Playlists", "Albums", "Liked songs"]);
  });

  it("does not add a Sonos tab beside All when providers() lists the local Sonos library", async () => {
    const prov = (id: string, name: string, caps: string[], kinds: string[]) =>
      ({ id, name, status: "connected", capabilities: caps, library_kinds: kinds });
    const sonos = prov("sonos", "Sonos", ["library", "playlist_edit"], ["favourites", "playlists"]);
    const base = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []) };
    const { el } = await library({ ...base, providers: vi.fn(async () => [sonos, prov("spotify", "Spotify", ["library"], ["playlists"])]) });
    const tabs = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    expect(tabs.map((b) => b.textContent!.trim())).toEqual(["All", "Spotify"]);
    document.body.innerHTML = "";
    const only = await library({ ...base, providers: vi.fn(async () => [sonos]) });
    expect(only.el.shadowRoot!.querySelector("[role=tablist]")).toBeNull();
  });

  const shelf = (title: string, provider: string) =>
    ({ title, provider, items: [{ ref: `${provider}:album:a`, kind: "album", title: "A", subtitle: null, art_url: null,
      duration_s: null, playable: true, browsable: true, editable: false, provider }] });
  const spotify = { id: "spotify", name: "Spotify", status: "connected", capabilities: ["library", "search"], library_kinds: ["playlists"] };
  const titles = (el: LibraryView) => [...el.shadowRoot!.querySelectorAll<HTMLElement & { shelf: { title: string } }>("re-shelf")]
    .map((s) => s.shelf.title);

  it("All shows every service's suggestions above the favourites", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
      home: vi.fn(async () => [shelf("Usually played now", "roomencore"), shelf("Made for you", "spotify")]),
      providers: vi.fn(async () => [spotify]), providerHome: vi.fn(async () => []), library: vi.fn(async () => ({ items: [], next: null })) };
    const { el } = await library(api);
    expect(el.shadowRoot!.querySelector("[role=tab][aria-selected=true]")!.textContent!.trim()).toBe("All");
    expect(titles(el)).toEqual(["Usually played now", "Made for you"]);
    expect(rows(el).map((r) => r.item.title)).toEqual(["Fave"]);
    expect(api.providerHome).not.toHaveBeenCalled();
  });

  it("a service tab shows only that service's suggestions, then its library", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []), home: vi.fn(async () => []),
      providers: vi.fn(async () => [spotify]), providerHome: vi.fn(async () => [shelf("Recently played on Spotify", "spotify")]),
      library: vi.fn(async () => ({ items: [], next: null })) };
    const { el } = await library(api);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    expect(api.providerHome).toHaveBeenCalledWith("spotify");
    expect(titles(el)).toEqual(["Recently played on Spotify"]);
    expect(el.shadowRoot!.querySelector(".chips")).not.toBeNull();
  });

  const prov = (id: string, name: string, kinds: string[]) =>
    ({ id, name, status: "connected", capabilities: ["library", "search"], library_kinds: kinds });
  const labels = (el: LibraryView, sel: string) => [...el.shadowRoot!.querySelectorAll(sel)].map((b) => b.textContent!.trim());
  const pressed = (el: LibraryView) => el.shadowRoot!.querySelector(".chips [aria-pressed=true]")!.textContent!.trim();
  const empty = { items: [], next: null };

  it("All has Sonos chips and shelves first", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []), home: vi.fn(async () => [shelf("Usually played now", "roomencore")]),
      providers: vi.fn(async () => [spotify]), providerHome: vi.fn(async () => []), library: vi.fn(async () => empty) };
    const { el } = await library(api);
    expect(labels(el, "[role=tab]")).toEqual(["All", "Spotify"]);
    expect(el.shadowRoot!.querySelector("[role=tab][aria-selected=true]")!.textContent!.trim()).toBe("All");
    expect(labels(el, ".chips .chip")).toEqual(["Favourites", "Playlists"]);
    expect(pressed(el)).toBe("Favourites");
    const order = [...el.shadowRoot!.querySelectorAll("re-shelf, .chips, re-media-row")].map((n) => n.localName === "div" ? "chips" : n.localName);
    expect(order).toEqual(["re-shelf", "chips", "re-media-row"]);
  });

  it("switching tab shows that service's kinds", async () => {
    const api = { favorites: vi.fn(async () => []), playlists: vi.fn(async () => []),
      providers: vi.fn(async () => [prov("spotify", "Spotify", ["playlists", "albums"]),
        prov("apple", "Apple Music", ["playlists", "albums", "artists", "songs", "stations"])]),
      library: vi.fn(async () => empty) };
    const { el } = await library(api);
    const tabs = () => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    tabs()[1]!.click(); await flush(el);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips .chip")[1]!.click(); await flush(el);
    expect(pressed(el)).toBe("Albums");
    tabs()[2]!.click(); await flush(el);
    expect(labels(el, ".chips .chip")).toEqual(["Playlists", "Albums", "Artists", "Songs", "Stations"]);
    expect(pressed(el)).toBe("Playlists");
    expect(api.library).toHaveBeenCalledWith("apple", "playlists");
    tabs()[1]!.click(); await flush(el);
    expect(pressed(el)).toBe("Albums");
  });

  it("falls back to All when the active service disappears", async () => {
    let list = [spotify];
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []), providers: vi.fn(async () => list), library: vi.fn(async () => empty) };
    const { el } = await library(api);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    list = [];
    el.rev = 1; await flush(el); await flush(el);
    expect(el.shadowRoot!.querySelector("[role=tablist]")).toBeNull();
    expect(labels(el, ".chips .chip")).toEqual(["Favourites", "Playlists"]);
    expect(rows(el).map((r) => r.item.title)).toEqual(["Fave"]);
  });

  it("failed page can retry", async () => {
    const mItem = { ref: "spotify:playlist:p1", kind: "playlist", title: "Mine", playable: true, browsable: true, editable: true, provider: "spotify" };
    const library_ = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ items: [mItem], next: null });
    const api = { favorites: vi.fn(async () => []), playlists: vi.fn(async () => []), providers: vi.fn(async () => [spotify]), library: library_ };
    const { el } = await library(api);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Couldn't load this list.");
    el.shadowRoot!.querySelector<HTMLButtonElement>(".retry")!.click(); await flush(el); await flush(el);
    expect(rows(el)).toHaveLength(1);
  });

  it("loads the next page by itself near the end, keeps the list when one fails, and only asks once at a time", async () => {
    const mk = (n: string) => ({ ref: "spotify:playlist:" + n, kind: "playlist", title: n, playable: true, browsable: true, editable: true, provider: "spotify" });
    const library_ = vi.fn()
      .mockResolvedValueOnce({ items: [mk("a")], next: "1" })
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ items: [mk("b")], next: null });
    const api = { favorites: vi.fn(async () => []), playlists: vi.fn(async () => []), providers: vi.fn(async () => [spotify]), library: library_ };
    const { el } = await library(api);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    expect(rows(el)).toHaveLength(1);
    const sentinel = () => el.shadowRoot!.querySelector("re-more");
    expect(sentinel()).not.toBeNull();
    sentinel()!.dispatchEvent(new CustomEvent("more", { bubbles: true, composed: true })); await flush(el);
    expect(rows(el)).toHaveLength(1);                      // the list stays when the page fails
    expect(el.shadowRoot!.textContent).not.toContain("Couldn't load this list.");
    expect(library_).toHaveBeenLastCalledWith("spotify", "playlists", "1");
    (sentinel() as HTMLElement & { failed: boolean }).failed = true;
    sentinel()!.dispatchEvent(new CustomEvent("more", { bubbles: true, composed: true })); await flush(el); await flush(el);
    expect(rows(el)).toHaveLength(2);
    expect(sentinel()).toBeNull();                         // no more pages: nothing left to load
  });

  it("no services linked: no tabs, but the Sonos chips and the services button stay", async () => {
    const { el, events } = await library({ favorites: async () => [], playlists: async () => [] });
    expect(el.shadowRoot!.querySelector("[role=tablist]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll(".services")).toHaveLength(1);
    expect(labels(el, ".chips .chip")).toEqual(["Favourites", "Playlists"]);
    el.shadowRoot!.querySelector<HTMLButtonElement>(".services")!.click();
    expect(events.map((e) => e[0])).toContain("services");
  });

  it("tabs are the first thing", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []), providers: vi.fn(async () => [spotify]), library: vi.fn(async () => empty) };
    const { el } = await library(api);
    const order = [...el.shadowRoot!.querySelectorAll("[role=tablist], .chips, re-media-row")].map((n) => n.localName === "div" ? (n.getAttribute("role") === "tablist" ? "tablist" : "chips") : n.localName);
    expect(order).toEqual(["tablist", "chips", "re-media-row"]);
  });

  it("a failing suggestions call leaves the library rows", async () => {
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
      home: vi.fn(async () => { throw new Error("down"); }) };
    const { el } = await library(api);
    expect(titles(el)).toEqual([]);
    expect(rows(el)).toHaveLength(1);
  });
});

describe("<re-playlist>", () => {
  const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => item({ id: `t${from + i}`, title: `T${from + i}`, kind: "track" }));
  it("pages the next 100 when the end scrolls into view, and stops at the total", async () => {
    const playlistItems = vi.fn(async (_id: string, offset = 0) => ({ items: page(offset, offset ? 20 : 100), total: 120 }));
    const el = document.createElement("re-playlist") as PlaylistView;
    el.api = { playlistItems } as never; el.actions = { playItem: vi.fn() } as never; el.group = group;
    el.item = item({ id: "p1", title: "Mix", kind: "playlist" });
    document.body.append(el);
    await flush(el);
    expect(playlistItems).toHaveBeenCalledWith("p1", 0, 100);
    expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(100);
    observers.forEach((f) => f()); await flush(el);
    expect(playlistItems).toHaveBeenLastCalledWith("p1", 100, 100);
    expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(120);
    observers.forEach((f) => f()); await flush(el);
    expect(playlistItems).toHaveBeenCalledTimes(2);
  });
});

describe("<re-services>", () => {
  const svcs = (linked: boolean): MusicService[] => [
    { name: "Apple Music", kind: "catalogue", linked: true }, { name: "Spotify", kind: "smapi", linked }];
  async function sheet(api: Record<string, unknown>) {
    const el = document.createElement("re-services") as ServicesSheet;
    el.api = api as never; document.body.append(el);
    el.open = true; await flush(el);
    return el;
  }
  const btn = (el: ServicesSheet, text: string) =>
    [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.includes(text))!;
  const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
  beforeEach(() => { tab.location.href = ""; tab.close.mockClear(); vi.stubGlobal("open", vi.fn(() => tab)); localStorage.clear(); });

  it("an old pending link is dropped, so a service linked elsewhere never shows a stale Done", async () => {
    localStorage.setItem("roomencore.linking", `Spotify|${Date.now() - 60 * 60_000}`);
    const el = await sheet({ musicServices: async () => svcs(false), beginLink: async () => "https://x", completeLink: vi.fn() });
    expect(btn(el, "Done")).toBeUndefined();
    expect(btn(el, "Link")).toBeDefined();
    expect(localStorage.getItem("roomencore.linking")).toBeNull();
  });

  it("a pending link survives a reload, so Done is still there when the person comes back", async () => {
    // The login can replace the app's page (or iOS can reload the PWA) before Done is tapped.
    let linked = false;
    const api = { musicServices: async () => svcs(linked), beginLink: async () => "https://x",
      completeLink: vi.fn(async () => { linked = true; }) };
    const first = await sheet(api);
    btn(first, "Link").click(); await flush(first);
    first.remove();
    const again = await sheet(api);
    btn(again, "Done – I've logged in").click(); await flush(again); await flush(again);
    expect(api.completeLink).toHaveBeenCalledWith("Spotify");
    again.remove();
    const after = await sheet(api);
    expect(btn(after, "Done")).toBeUndefined();
  });

  it("Link opens the tab synchronously, sets its URL after beginLink, then Done calls completeLink and refreshes", async () => {
    let linked = false;
    const api = { musicServices: vi.fn(async () => svcs(linked)), beginLink: vi.fn(async () => "https://login.example/x"),
      completeLink: vi.fn(async () => { linked = true; }) };
    const el = await sheet(api);
    btn(el, "Link").click();
    expect(window.open).toHaveBeenCalledTimes(1); // before beginLink resolves
    await flush(el);
    expect(api.beginLink).toHaveBeenCalledWith("Spotify");
    expect(tab.location.href).toBe("https://login.example/x");
    expect(api.completeLink).not.toHaveBeenCalled();
    btn(el, "Done – I've logged in").click(); await flush(el); await flush(el);
    expect(api.completeLink).toHaveBeenCalledWith("Spotify");
    expect(api.musicServices).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.textContent).toContain("Linked");
    expect(btn(el, "Done")).toBeUndefined();
  });

  it("invalid_request shows the not-linked-yet line and keeps Done", async () => {
    const api = { musicServices: async () => svcs(false), beginLink: async () => "https://x",
      completeLink: vi.fn(async () => { throw new ApiError(400, "invalid_request"); }) };
    const el = await sheet(api);
    btn(el, "Link").click(); await flush(el);
    btn(el, "Done – I've logged in").click(); await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Not linked yet. Finish logging in, then try again.");
    expect(btn(el, "Done – I've logged in")).toBeDefined();
  });

  it("closes the pre-opened tab when beginLink fails", async () => {
    const api = { musicServices: async () => svcs(false), beginLink: async () => { throw new Error("x"); }, completeLink: vi.fn() };
    const el = await sheet(api);
    btn(el, "Link").click(); await flush(el);
    expect(tab.close).toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).toContain("Couldn't start linking. Try again.");
  });
});

describe("<re-app> library wiring", () => {
  async function app() {
    const el = document.createElement("re-app") as AppRoot;
    document.body.append(el);
    const store = { status: "open", state: null, selectedGroupId: null, subscribe: () => () => {}, stop() {}, start: async () => {}, select() {} };
    const api = { favorites: async () => [], playlists: async () => [], musicServices: async () => [], playlistItems: async () => ({ items: [], total: 0 }),
      album: async () => ({ album: item(), tracks: [] }) };
    el.attach(store as never, null, api as never);
    await el.updateComplete;
    return el;
  }
  const open = (el: AppRoot, name: string, detail: unknown) =>
    el.shadowRoot!.querySelector("main")!.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

  it("link-service opens the music accounts sheet", async () => {
    const el = await app();
    open(el, "link-service", { service: "Spotify" }); await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-accounts")!.hasAttribute("open")).toBe(true);
  });

  it("open branches on kind: playlist opens re-playlist, album opens re-album", async () => {
    const el = await app();
    open(el, "open", item({ kind: "playlist" })); await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-playlist")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("re-album")).toBeNull();
    el.shadowRoot!.querySelector("re-playlist")!.dispatchEvent(new CustomEvent("back")); await el.updateComplete;
    open(el, "open", item({ kind: "album" })); await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-album")).not.toBeNull();
  });

  it("a music-service playlist opens as a track list from the service, like an album", async () => {
    const el = await app();
    open(el, "open", item({ kind: "playlist", service: "Spotify" })); await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-album")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("re-playlist")).toBeNull();
  });

  it("an item with a ref opens the provider detail view", async () => {
    const el = await app();
    open(el, "open", { ref: "fake:playlist:p1", kind: "playlist", title: "Mix", playable: true, browsable: true, editable: false, provider: "fake" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-music-detail")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("re-album")).toBeNull();
  });
});

describe("<re-library house> playlist overview", () => {
  const mix = item({ id: "p1", title: "Mix", kind: "playlist", uri: "pl:1", art_url: "http://x/mix.jpg" });
  const chill = item({ id: "p2", title: "Chill", kind: "playlist", uri: "pl:2" });
  const api = { favorites: async () => [], playlists: async () => [mix, chill] };

  async function houseLibrary() {
    localStorage.setItem("roomencore.library.seg", "playlists");
    const playItem = vi.fn(() => "Playing Mix");
    const el = document.createElement("re-library") as LibraryView;
    el.house = true;
    el.api = api as never; el.actions = { playItem } as never; el.group = group;
    const events: Array<[string, unknown]> = [];
    for (const n of ["toast", "open"]) el.addEventListener(n, (e) => events.push([n, (e as CustomEvent).detail]));
    document.body.append(el);
    await flush(el);
    return { el, playItem, events };
  }

  it("shows the playlists as a cover grid instead of rows", async () => {
    const { el } = await houseLibrary();
    const grid = el.shadowRoot!.querySelector("re-playlist-grid")!;
    expect(rows(el)).toHaveLength(0);
    const tiles = [...grid.shadowRoot!.querySelectorAll(".tile")];
    expect(tiles.map((t) => t.querySelector(".name")!.textContent!.trim())).toEqual(["Mix", "Chill"]);
    expect(tiles[0]!.querySelector("img")!.getAttribute("src")).toBe("http://x/mix.jpg");
  });

  it("a tile opens the playlist; its play button plays it now in the shown group", async () => {
    const { el, playItem, events } = await houseLibrary();
    const grid = el.shadowRoot!.querySelector("re-playlist-grid")!;
    grid.shadowRoot!.querySelector<HTMLElement>(".tile .open")!.click();
    expect(events).toContainEqual(["open", mix]);
    grid.shadowRoot!.querySelector<HTMLElement>("[aria-label='Play Chill']")!.click();
    expect(playItem.mock.calls[0]!.slice(0, 3)).toEqual(["g1", chill, "play_now"]);
    expect(events).toContainEqual(["toast", "Playing Mix"]);
  });

  it("favourites stay rows in house mode, and the card keeps playlist rows", async () => {
    const { el } = await houseLibrary();
    el.shadowRoot!.querySelector<HTMLElement>(".chips .chip")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("re-playlist-grid")).toBeNull();
    const card = await library(api);
    card.el.shadowRoot!.querySelectorAll<HTMLElement>(".chips .chip")[1]!.click();
    await flush(card.el);
    expect(card.el.shadowRoot!.querySelector("re-playlist-grid")).toBeNull();
    expect(rows(card.el)).toHaveLength(2);
  });
});

describe("<re-library> New playlist", () => {
  const fav = item({ id: "f1", title: "Fave" });
  const prov = (id: string, caps: string[]) => ({ id, name: id, status: "connected", capabilities: ["library", ...caps], library_kinds: ["playlists"] });
  const mk = (provs: unknown[]) => ({ favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
    providers: vi.fn(async () => provs), library: vi.fn(async () => ({ items: [], next: null })) });
  const btn = (el: LibraryView) => el.shadowRoot!.querySelector<HTMLButtonElement>(".newpl");
  const chip = async (el: LibraryView, label: string) => {
    [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips .chip")].find((b) => b.textContent!.trim() === label)!.click();
    await flush(el);
  };

  it("All tab: shown with the Playlists chip (Sonos), hidden on Favourites", async () => {
    const { el, events } = await library(mk([]));
    expect(btn(el)).toBeNull();
    await chip(el, "Playlists");
    btn(el)!.click();
    expect(events).toContainEqual(["new-playlist", { provider: "sonos" }]);
    await chip(el, "Favourites");
    expect(btn(el)).toBeNull();
  });

  it("provider tab: only when the provider can edit playlists, with its id", async () => {
    const { el, events } = await library(mk([prov("apple", ["playlist_edit"]), prov("tidal", [])]));
    const tabs = () => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    tabs()[1]!.click(); await flush(el);
    btn(el)!.click();
    expect(events).toContainEqual(["new-playlist", { provider: "apple" }]);
    tabs()[2]!.click(); await flush(el);
    expect(btn(el)).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("can't be edited here");
  });

  it("Spotify linked through Sonos shows no button and says why", async () => {
    const { el } = await library(mk([prov("spotify", [])]));
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click(); await flush(el);
    expect(btn(el)).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Spotify linked through Sonos can't be edited here.");
  });
});

describe("<re-library> an added service", () => {
  const fav = item({ id: "f1", title: "Fave" });
  const folder = { ref: "s303:shelf:f", kind: "shelf", title: "Podcasts", playable: false, browsable: true, editable: false, provider: "s303" };
  const svc = { id: "s303", name: "Cloud Tunes", status: "connected", capabilities: ["library", "search"], library_kinds: ["browse"], service_id: 303 };

  it("shows its folders with no chip for the only kind, and drops the tab on rev once removed", async () => {
    let list = [svc];
    const api = { favorites: vi.fn(async () => [fav]), playlists: vi.fn(async () => []),
      providers: vi.fn(async () => list), library: vi.fn(async () => ({ items: [folder], next: null })) };
    const { el } = await library(api);
    const tabs = () => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=tab]")];
    tabs()[1]!.click(); await flush(el);
    expect(api.library).toHaveBeenCalledWith("s303", "browse");
    expect(el.shadowRoot!.querySelectorAll(".chips .chip")).toHaveLength(0);
    const r = rows(el)[0]!;
    await r.updateComplete;
    expect(r.shadowRoot!.querySelector(".more")).not.toBeNull();
    expect(r.shadowRoot!.querySelector(".main")!.getAttribute("aria-label")).toBe("Open Podcasts");
    list = [];
    el.rev = 1; await flush(el); await flush(el);
    expect(tabs()).toHaveLength(0);
    expect(rows(el).map((x) => x.item.title)).toEqual(["Fave"]);
  });
});
