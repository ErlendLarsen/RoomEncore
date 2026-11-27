import { afterEach, describe, expect, it, vi } from "vitest";
import type { Group, MediaItem, MusicItem, MusicProvider, Shelf } from "@roomencore/client";
import "../src/views/discover-view";
import type { DiscoverView } from "../src/views/discover-view";

const station = (id: string, queueable = false): MediaItem =>
  ({ id, title: `S${id}`, subtitle: null, art_url: null, kind: "station" as never, service: "s", uri: id, metadata: null, queueable });
const mi = (id: string): MusicItem =>
  ({ ref: `apple:station:${id}`, kind: "station", title: `St ${id}`, playable: true, browsable: false, editable: false, provider: "apple" });
const prov = (id: string, name: string, kinds: string[], status: MusicProvider["status"] = "connected"): MusicProvider =>
  ({ id, name, status, capabilities: [], library_kinds: kinds });
const group = { id: "g1", name: "Kitchen" } as Group;
const flush = async (el: { updateComplete: Promise<boolean> }) => {
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; }
};

function fake(over: Record<string, unknown> = {}) {
  return {
    favorites: vi.fn(async () => [station("1")]),
    providers: vi.fn(async () => [prov("apple", "Apple Music", ["playlists", "stations"])]),
    library: vi.fn(async () => ({ items: [mi("1")], next: null })),
    discover: vi.fn(async () => []),
    ...over,
  };
}

async function mount(api: Record<string, unknown>) {
  const el = document.createElement("re-discover") as DiscoverView;
  el.api = api as never; el.group = group; el.actions = { playItem: vi.fn(), playRef: vi.fn() } as never;
  document.body.append(el);
  await flush(el);
  return el;
}
const headings = (el: DiscoverView) => [
  ...[...el.shadowRoot!.querySelectorAll("re-station-shelf")].map((s) => (s as unknown as { heading: string }).heading),
  ...[...el.shadowRoot!.querySelectorAll("re-shelf")].map((s) => (s as unknown as { shelf: { title: string } }).shelf.title),
];
const text = (el: DiscoverView) => el.shadowRoot!.textContent!;

afterEach(() => { document.body.innerHTML = ""; });

const sp = (title: string): Shelf =>
  ({ title, provider: "spotify", items: [{ ref: "spotify:playlist:x", kind: "playlist", title: "P", playable: true, browsable: true, editable: false, provider: "spotify" }] });

describe("<re-discover> spotify shelves", () => {
  const provs = vi.fn(async () => [prov("spotify", "Spotify", ["playlists"]), prov("apple", "Apple Music", ["stations"], "not_connected")]);

  it("shows the discover shelves after Radio, in order", async () => {
    const api = fake({ providers: provs, discover: vi.fn(async () => [sp("Made for you"), sp("Charts")]) });
    const el = await mount(api);
    expect(api.discover).toHaveBeenCalledWith("spotify");
    expect(headings(el)).toEqual(["Radio", "Made for you", "Charts"]);
  });

  it("puts station shelves before discover shelves", async () => {
    const api = fake({
      providers: vi.fn(async () => [prov("spotify", "Spotify", ["playlists"]), prov("apple", "Apple Music", ["stations"])]),
      discover: vi.fn(async (id: string) => (id === "spotify" ? [sp("Charts")] : [])),
    });
    const el = await mount(api);
    expect(headings(el)).toEqual(["Radio", "Apple Music stations", "Charts"]);
    const order = [...el.shadowRoot!.querySelectorAll("re-station-shelf, re-shelf")].map((n) => n.localName);
    expect(order).toEqual(["re-station-shelf", "re-shelf", "re-shelf"]);
  });

  it("a rejected discover still shows Radio", async () => {
    const el = await mount(fake({ providers: provs, discover: vi.fn(async () => { throw new Error("409"); }) }));
    expect(headings(el)).toEqual(["Radio"]);
    expect(text(el)).not.toContain("Couldn't load Discover");
  });

  it("does not ask a disconnected provider", async () => {
    const api = fake({ providers: vi.fn(async () => [prov("spotify", "Spotify", [], "not_connected")]) });
    await mount(api);
    expect(api.discover).not.toHaveBeenCalled();
  });

  it("the empty state does not say radio only", async () => {
    const el = await mount(fake({ favorites: vi.fn(async () => []), providers: vi.fn(async () => []) }));
    expect(text(el)).toContain("Nothing to discover yet. Link a music service to see what's on it here.");
  });
});

describe("<re-discover>", () => {
  it("shows radio and service stations in order", async () => {
    const el = await mount(fake());
    expect(headings(el)).toEqual(["Radio", "Apple Music stations"]);
    const order = [...el.shadowRoot!.querySelectorAll("re-station-shelf, re-shelf")].map((n) => n.localName);
    expect(order).toEqual(["re-station-shelf", "re-shelf"]);
  });

  it("a favourite that can be queued is not in Radio", async () => {
    const el = await mount(fake({ favorites: vi.fn(async () => [station("1"), station("2", true)]) }));
    const shelf = el.shadowRoot!.querySelector("re-station-shelf") as unknown as { items: MediaItem[] };
    expect(shelf.items.map((i) => i.id)).toEqual(["1"]);
  });

  it("a service without stations gets no shelf", async () => {
    const api = fake({ providers: vi.fn(async () => [
      prov("spotify", "Spotify", ["playlists"]), prov("apple", "Apple Music", ["stations"], "not_connected")]) });
    const el = await mount(api);
    expect(api.library).not.toHaveBeenCalled();
    expect(headings(el)).toEqual(["Radio"]);
  });

  it("does not show Home or All content", async () => {
    const el = await mount(fake());
    expect(text(el)).not.toContain("Suggested for you");
    expect(text(el)).not.toContain("Recently played");
  });

  it("hides sections with no data", async () => {
    const el = await mount(fake({ favorites: vi.fn(async () => [station("1", true)]) }));
    expect(headings(el)).toEqual(["Apple Music stations"]);
  });

  it("shows the empty state", async () => {
    const el = await mount(fake({ favorites: vi.fn(async () => []), providers: vi.fn(async () => []) }));
    expect(text(el)).toContain("Nothing to discover yet");
    const on = vi.fn();
    el.addEventListener("browse-services", on);
    const btn = [...el.shadowRoot!.querySelectorAll("button")].find((b) => /Music services/.test(b.textContent!))!;
    btn.click();
    expect(on).toHaveBeenCalledTimes(1);
  });

  it("one failed call hides only its section", async () => {
    const el = await mount(fake({ library: vi.fn(async () => { throw new Error("x"); }) }));
    expect(headings(el)).toEqual(["Radio"]);
    expect(text(el)).not.toContain("Couldn't load");
  });

  it("shows retry when everything failed", async () => {
    const api = fake({ favorites: vi.fn(async () => { throw new Error("x"); }), providers: vi.fn(async () => { throw new Error("x"); }) });
    const el = await mount(api);
    expect(text(el)).toContain("Couldn't load Discover.");
    const retry = [...el.shadowRoot!.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Retry")!;
    retry.click();
    await flush(el);
    expect(api.favorites).toHaveBeenCalledTimes(2);
  });

  it("reloads when rev changes", async () => {
    const api = fake();
    const el = await mount(api);
    el.rev = 1;
    await flush(el);
    expect(api.favorites).toHaveBeenCalledTimes(2);
  });

  it("ignores a stale load", async () => {
    let first!: (v: MediaItem[]) => void;
    const favorites = vi.fn()
      .mockImplementationOnce(() => new Promise<MediaItem[]>((r) => { first = r; }))
      .mockImplementation(async () => [station("new")]);
    const el = await mount(fake({ favorites }));
    el.rev = 1;
    await flush(el);
    first([station("old")]);
    await flush(el);
    const shelf = el.shadowRoot!.querySelector("re-station-shelf") as unknown as { items: MediaItem[] };
    expect(shelf.items.map((i) => i.id)).toEqual(["new"]);
  });

  it("ignores a load that finishes after removal", async () => {
    let done!: (v: MediaItem[]) => void;
    const api = fake({ favorites: vi.fn(() => new Promise<MediaItem[]>((r) => { done = r; })) });
    const el = document.createElement("re-discover") as DiscoverView;
    el.api = api as never;
    document.body.append(el);
    await el.updateComplete;
    el.remove();
    done([station("1")]);
    await new Promise((r) => setTimeout(r, 0));
    expect(el.shadowRoot!.querySelector("re-station-shelf")).toBeNull();
  });
});
