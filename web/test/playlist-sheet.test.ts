import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@roomencore/client";
import "../src/views/playlist-sheet";
import type { PlaylistSheet, PlaylistSource } from "../src/views/playlist-sheet";
import "../src/views/item-menu";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

const pl = (id: string, title: string) => ({ id, title, kind: "playlist", uri: `pl:${id}`, queueable: true }) as MediaItem;
const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "t1", title: "Dreams", subtitle: "Fleetwood Mac", art_url: null, kind: "track", service: "Apple Music",
    uri: "track:1", metadata: "<DIDL/>", queueable: true, ...over });
const tick = () => new Promise((r) => setTimeout(r, 0));

function makeApi(over: Record<string, unknown> = {}) {
  return {
    playlists: vi.fn(async () => [pl("p1", "Road trip"), pl("p2", "Focus")]),
    createPlaylist: vi.fn(async () => "new1"),
    addToPlaylist: vi.fn(async () => undefined),
    ...over,
  };
}

async function sheet(api: ReturnType<typeof makeApi>, source: PlaylistSource) {
  const el = document.createElement("re-playlist-sheet") as PlaylistSheet;
  el.api = api as never; el.source = source;
  const events: Array<[string, unknown]> = [];
  for (const n of ["toast", "close"]) el.addEventListener(n, (e) => events.push([n, (e as CustomEvent).detail]));
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await el.updateComplete;
  return { el, events };
}
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];

describe("<re-playlist-sheet>", () => {
  it("a search row adds {uri, metadata} to the tapped playlist, toasting before the answer", async () => {
    const api = makeApi({ addToPlaylist: vi.fn(() => new Promise(() => {})) });
    const { el, events } = await sheet(api, { uri: "track:1", metadata: "<DIDL/>" });
    expect($$(el, "[data-pl]").map((b) => b.textContent!.trim())).toEqual(["Road trip", "Focus"]);
    $$(el, "[data-pl]")[0]!.click();
    expect(api.addToPlaylist).toHaveBeenCalledWith("p1", { uri: "track:1", metadata: "<DIDL/>" });
    expect(events).toEqual([["toast", "Added to Road trip"], ["close", null]]);
  });

  it("a queue source goes through as {group_id, queue_position}", async () => {
    const api = makeApi();
    const { el } = await sheet(api, { group_id: "LR", queue_position: 4 });
    $$(el, "[data-pl]")[1]!.click();
    expect(api.addToPlaylist).toHaveBeenCalledWith("p2", { group_id: "LR", queue_position: 4 });
  });

  it("New playlist creates, then adds to the returned id", async () => {
    const api = makeApi();
    const { el, events } = await sheet(api, { uri: "track:1" });
    $(el, "[data-new]").click(); await el.updateComplete;
    const input = $(el, "input") as HTMLInputElement;
    expect(getComputedStyle(input).fontSize).toBe("16px");
    expect(($(el, ".create") as HTMLButtonElement).disabled).toBe(true);
    input.value = " Late night "; input.dispatchEvent(new Event("input")); await el.updateComplete;
    $(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(events[0]).toEqual(["toast", "Added to Late night"]);
    await vi.waitFor(() => expect(api.addToPlaylist).toHaveBeenCalled());
    expect(api.createPlaylist).toHaveBeenCalledWith("Late night");
    expect(api.addToPlaylist).toHaveBeenCalledWith("new1", { uri: "track:1" });
  });

  it("a rejected add shows the failure toast", async () => {
    const api = makeApi({ addToPlaylist: vi.fn(async () => { throw new Error("x"); }) });
    const { el, events } = await sheet(api, { uri: "track:1" });
    $$(el, "[data-pl]")[0]!.click();
    await tick();
    expect(events.map((e) => e[1])).toContain("Couldn't add to Road trip");
  });

  it("a rejected create shows the failure toast and never adds", async () => {
    const api = makeApi({ createPlaylist: vi.fn(async () => { throw new Error("x"); }) });
    const { el, events } = await sheet(api, { uri: "track:1" });
    $(el, "[data-new]").click(); await el.updateComplete;
    const input = $(el, "input") as HTMLInputElement;
    input.value = "Mix"; input.dispatchEvent(new Event("input")); await el.updateComplete;
    $(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    await tick();
    expect(events.map((e) => e[1])).toContain("Couldn't add to Mix");
    expect(api.addToPlaylist).not.toHaveBeenCalled();
  });
});

describe("<re-playlist-sheet> with a music ref", () => {
  const mpl = (provider: string, id: string, title: string, editable = true) =>
    ({ ref: `${provider}:playlist:${id}`, kind: "playlist", title, playable: true, browsable: true, editable, provider });
  function musicApi(over: Record<string, unknown> = {}) {
    return {
      library: vi.fn(async (provider: string) => ({
        items: provider === "sonos" ? [mpl("sonos", "s1", "Kitchen mix")]
          : [mpl(provider, "a1", "Mine"), mpl(provider, "a2", "Theirs", false)],
        next: null,
      })),
      addToMusicPlaylist: vi.fn(async () => ({ duplicates: [] as string[] })),
      createMusicPlaylist: vi.fn(async (provider: string, name: string) => mpl(provider, "new", name)),
      children: vi.fn(async () => ({ items: [{ entry_id: "0@u1" }, { entry_id: "1@u1" }], next: null })),
      removeFromPlaylist: vi.fn(async () => undefined),
      ...over,
    };
  }
  const msheet = (api: ReturnType<typeof musicApi>, ref: string, provider: string) =>
    sheet(api as never, { ref, provider });
  const titles = (el: Element) => $$(el, "[data-pl]").map((b) => b.textContent!.trim());
  const settle = async (el: PlaylistSheet) => { for (let i = 0; i < 3; i++) { await tick(); await el.updateComplete; } };
  afterEach(() => localStorage.clear());

  it("an Apple track lists its editable Apple playlists and the Sonos ones", async () => {
    const api = musicApi();
    const { el } = await msheet(api, "apple:track:1", "apple");
    expect(api.library).toHaveBeenCalledWith("apple", "playlists", undefined);
    expect(api.library).toHaveBeenCalledWith("sonos", "playlists", undefined);
    expect(titles(el).sort()).toEqual(["Kitchen mix", "Mine"]);
  });

  it("a raw ref lists Sonos playlists only", async () => {
    const api = musicApi();
    const { el } = await msheet(api, "sonos:raw:eA", "sonos");
    expect(api.library.mock.calls.map((c) => c[0])).toEqual(["sonos"]);
    expect(titles(el)).toEqual(["Kitchen mix"]);
  });

  it("puts recently used playlists first", async () => {
    localStorage.setItem("roomencore.recentPlaylists", JSON.stringify(["apple:playlist:a1"]));
    const { el } = await msheet(musicApi(), "apple:track:1", "apple");
    expect(titles(el)[0]).toBe("Mine");
    expect(el.shadowRoot!.textContent).toContain("Recent");
  });

  it("adds by ref, then toasts, closes and remembers the playlist", async () => {
    const api = musicApi();
    const { el, events } = await msheet(api, "apple:track:1", "apple");
    $$(el, "[data-pl]").find((b) => b.textContent!.includes("Mine"))!.click();
    await settle(el);
    expect(api.addToMusicPlaylist).toHaveBeenCalledWith("apple:playlist:a1", ["apple:track:1"]);
    expect(events).toEqual([["toast", "Added to Mine"], ["close", null]]);
    expect(JSON.parse(localStorage.getItem("roomencore.recentPlaylists")!)).toEqual(["apple:playlist:a1"]);
  });

  it("a failed add says so and closes", async () => {
    const api = musicApi({ addToMusicPlaylist: vi.fn(async () => { throw new Error("x"); }) });
    const { el, events } = await msheet(api, "apple:track:1", "apple");
    $$(el, "[data-pl]").find((b) => b.textContent!.includes("Mine"))!.click();
    await settle(el);
    expect(events).toEqual([["close", null], ["toast", "Couldn't add to Mine"]]);
  });

  it("a duplicate asks first; No removes the entry just added", async () => {
    const api = musicApi({ addToMusicPlaylist: vi.fn(async () => ({ duplicates: ["sonos:raw:eA"] })) });
    const { el, events } = await msheet(api, "sonos:raw:eA", "sonos");
    $$(el, "[data-pl]")[0]!.click();
    await settle(el);
    expect(el.shadowRoot!.textContent).toContain("Already in playlist. Add anyway?");
    expect(events).toEqual([]);
    $(el, "[data-no]").click();
    await settle(el);
    expect(api.removeFromPlaylist).toHaveBeenCalledWith("sonos:playlist:s1", ["1@u1"]);
    expect(events).toEqual([["close", null]]);
  });

  it("an Apple duplicate can't be undone safely, so it never asks and never removes", async () => {
    const api = musicApi({ addToMusicPlaylist: vi.fn(async () => ({ duplicates: ["apple:track:1"] })) });
    const { el, events } = await msheet(api, "apple:track:1", "apple");
    $$(el, "[data-pl]").find((b) => b.textContent!.includes("Mine"))!.click();
    await settle(el);
    expect(el.shadowRoot!.textContent).not.toContain("Add anyway?");
    expect(api.removeFromPlaylist).not.toHaveBeenCalled();
    expect(events).toEqual([["toast", "Added to Mine — it's in there twice now"], ["close", null]]);
  });

  it("a duplicate kept with Yes toasts and closes", async () => {
    const api = musicApi({ addToMusicPlaylist: vi.fn(async () => ({ duplicates: ["x"] })) });
    const { el, events } = await msheet(api, "sonos:raw:eA", "sonos");
    $$(el, "[data-pl]")[0]!.click();
    await settle(el);
    $(el, "[data-yes]").click();
    expect(api.removeFromPlaylist).not.toHaveBeenCalled();
    expect(events).toEqual([["toast", "Added to Kitchen mix"], ["close", null]]);
  });

  it("New playlist creates in the item's provider, then adds", async () => {
    const api = musicApi();
    const { el } = await msheet(api, "apple:track:1", "apple");
    $(el, "[data-new]").click(); await el.updateComplete;
    const input = $(el, "input") as HTMLInputElement;
    input.value = "Road"; input.dispatchEvent(new Event("input")); await el.updateComplete;
    $(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    await settle(el);
    expect(api.createMusicPlaylist).toHaveBeenCalledWith("apple", "Road");
    expect(api.addToMusicPlaylist).toHaveBeenCalledWith("apple:playlist:new", ["apple:track:1"]);
  });

  it("New playlist goes to Sonos when the item's provider can't edit playlists (Spotify linked via Sonos)", async () => {
    const api = musicApi({ providers: vi.fn(async () => [{ id: "spotify", capabilities: ["search"] }]) });
    const { el } = await msheet(api, "spotify:track:spotify:track:x", "spotify");
    await settle(el);
    $(el, "[data-new]").click(); await el.updateComplete;
    const input = $(el, "input") as HTMLInputElement;
    input.value = "Road"; input.dispatchEvent(new Event("input")); await el.updateComplete;
    $(el, "form").dispatchEvent(new Event("submit", { cancelable: true }));
    await settle(el);
    expect(api.createMusicPlaylist).toHaveBeenCalledWith("sonos", "Road");
  });
});

async function app(api: unknown, playItem = vi.fn(() => "Added to queue")) {
  const el = document.createElement("re-app") as AppRoot;
  document.body.append(el);
  const store = await storeWith(household(group({ queue_position: 2 })));
  store.select("LR");
  el.attach(store as never, { playItem } as never, api as never);
  await el.updateComplete;
  return { el, playItem };
}
const more = (el: AppRoot, detail: MediaItem) =>
  el.shadowRoot!.querySelector("main")!.dispatchEvent(new CustomEvent("more", { detail, bubbles: true, composed: true }));
const labels = (el: AppRoot) => $$($(el, "re-item-menu"), ".go").map((b) => b.textContent!.trim());

describe("<re-app> item menu", () => {
  it("⋯ on a track offers all four actions; Play next goes through playItem", async () => {
    const { el, playItem } = await app(makeApi());
    more(el, item()); await el.updateComplete;
    expect(labels(el)).toEqual(["Play now", "Play next", "Add to queue", "Add to playlist"]);
    $$($(el, "re-item-menu"), ".go")[1]!.click(); await el.updateComplete;
    expect(playItem).toHaveBeenCalledWith("LR", item(), "next", expect.any(Function));
    expect(($(el, "re-toast") as never as { message: string }).message).toBe("Added to queue");
    expect(($(el, "re-item-menu") as never as { open: boolean }).open).toBe(false);
  });

  it("a station (not queueable) offers only Play now", async () => {
    const { el } = await app(makeApi());
    more(el, item({ queueable: false })); await el.updateComplete;
    expect(labels(el)).toEqual(["Play now"]);
  });

  it("Add to playlist opens the sheet with the item's uri and metadata", async () => {
    const api = makeApi();
    const { el } = await app(api);
    more(el, item()); await el.updateComplete;
    $$($(el, "re-item-menu"), ".go")[3]!.click(); await el.updateComplete;
    const s = $(el, "re-playlist-sheet") as PlaylistSheet;
    expect(s.open).toBe(true);
    expect(s.source).toEqual({ uri: "track:1", metadata: "<DIDL/>" });
  });

  it("a queue row's playlist-add and now playing's ⋯ send the queue position", async () => {
    const { el } = await app(makeApi());
    const q = $(el, "re-queue");
    q.dispatchEvent(new CustomEvent("playlist-add", { detail: { group_id: "LR", queue_position: 7 }, bubbles: true, composed: true }));
    await el.updateComplete;
    expect(($(el, "re-playlist-sheet") as PlaylistSheet).source).toEqual({ group_id: "LR", queue_position: 7 });

    const np = $(el, "re-now-playing");
    ($(np, "[data-more]") as HTMLElement).click(); await (np as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    ($(np, "re-player-menu") as HTMLElement).shadowRoot!.querySelector<HTMLElement>("[data-menu=playlist]")!.click();
    await el.updateComplete;
    expect(($(el, "re-playlist-sheet") as PlaylistSheet).source).toEqual({ group_id: "LR", queue_position: 2 });
  });
});

describe("<re-playlist-sheet> for a service that can't edit playlists", () => {
  it("lists only Sonos playlists, without asking the service", async () => {
    const library = vi.fn(async (p: string) => {
      if (p !== "sonos") throw new Error("not connected");
      return { items: [{ ref: "sonos:playlist:1", title: "Kitchen", editable: true }], next: null };
    });
    const providers = vi.fn(async () => [{ id: "apple", capabilities: ["links"] }]);
    const { el } = await sheet(makeApi({ library, providers }), { ref: "apple:track:10", provider: "apple" });
    expect($$(el, "[data-pl]").map((b) => b.textContent!.trim())).toEqual(["Kitchen"]);
    expect(library).toHaveBeenCalledTimes(1);
  });
});
