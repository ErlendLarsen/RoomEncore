import type { MusicItem, Shelf } from "@roomencore/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/home-view";
import type { HomeView } from "../src/views/home-view";
import "../src/views/shelf";
import "../src/views/station-shelf";
import "../src/views/discover-view";
import "../src/views/library-view";
import "../src/views/playlist-view";
import "../src/views/album-view";
import "../src/views/artist-view";
import "../src/views/music-detail-view";
import "../src/views/search-view";
import { layoutStyles } from "../src/layout-styles";
import { group, household } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r));
const never = () => new Promise<never>(() => {});

async function mount<T extends HTMLElement = HTMLElement>(tag: string, props: object) {
  const el = Object.assign(document.createElement(tag), props) as T & { updateComplete: Promise<unknown> };
  document.body.append(el);
  await el.updateComplete; await tick(); await el.updateComplete;
  return el;
}
const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
const css = (tag: string) => (customElements.get(tag) as unknown as { styles: { cssText?: string }[] }).styles
  .flat().map((s) => s.cssText).join(" ").replace(/\s+/g, " ");

describe("Home", () => {
  const props = (over: object) => ({ state: household(group()), group: group(), scenes: [], ...over });

  it("offers New scene as a row beside Edit Home when there are no scenes", async () => {
    const el = await mount<HomeView>("re-home", props({ editable: true }));
    const r = el.shadowRoot!;
    expect(r.querySelector("re-scenes")).toBeNull();
    const row = r.querySelector<HTMLElement>("re-row-group [data-new-scene]")!;
    let n = 0;
    el.addEventListener("new-scene", () => n++);
    row.shadowRoot!.querySelector("button")!.click();
    expect(n).toBe(1);
  });
  it("keeps the scenes block where there is no Edit Home row, and when scenes exist", async () => {
    expect((await mount("re-home", props({ editable: false }))).shadowRoot!.querySelector("re-scenes")).not.toBeNull();
    const el = await mount("re-home", props({ editable: true, scenes: [{ id: "s", name: "S", speakers: [] }] }));
    expect(el.shadowRoot!.querySelector("re-scenes")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-new-scene]")).toBeNull();
  });
  it("keeps speaker tiles the same height, lets an odd last tile fill its row, and keeps glass under the tint", () => {
    const s = css("re-home");
    expect(s).toMatch(/\.vol \{[^}]*min-height: 44px/);
    expect(s).toMatch(/\.tile:last-child:nth-child\(odd\) \{ grid-column: 1 \/ -1/);
    expect(s).toMatch(/\.tile\[data-here\] \{[^}]*var\(--glass\)/);
  });
  it("keeps an Up next title on one line", () => {
    expect(css("re-home")).toMatch(/\.next \.t b \{[^}]*text-overflow: ellipsis/);
  });
});

describe("cover fallback", () => {
  const it_ = (over: object): MusicItem => ({ ref: "a:1", kind: "album", title: "A", playable: true, browsable: true,
    editable: false, provider: "apple", ...over });

  it("draws an icon on a shelf tile without art and behind a tile with art", async () => {
    const shelf: Shelf = { title: "T", provider: "apple", items: [it_({}), it_({ art_url: "http://x/a.png" })] };
    const el = await mount("re-shelf", { shelf });
    const tiles = [...el.shadowRoot!.querySelectorAll(".tile i")];
    expect(tiles.map((t) => !!t.querySelector("svg"))).toEqual([true, true]);
    expect(tiles[1]!.querySelector("img")).not.toBeNull();
    tiles[1]!.querySelector("img")!.dispatchEvent(new Event("error"));
    expect(tiles[1]!.querySelector("img")).toBeNull();
  });
  it("draws an icon on a station without art", async () => {
    const el = await mount("re-station-shelf", { heading: "Radio", items: [{ id: "1", title: "S", art_url: null }] });
    expect(el.shadowRoot!.querySelector(".tile i svg")).not.toBeNull();
  });
});

describe("loading and empty states", () => {
  const item = { ref: "a:1", kind: "album", title: "A", playable: true, browsable: true, editable: false, provider: "apple",
    id: "1", service: "Sonos" };

  it("Discover says it is loading", async () => {
    const el = await mount("re-discover", { api: { favorites: never, providers: never } });
    expect(text(el)).toContain("Loading");
  });
  it("Discover's empty state has a glyph", async () => {
    const el = await mount("re-discover", { api: { favorites: vi.fn(async () => []), providers: vi.fn(async () => []) } });
    expect(el.shadowRoot!.querySelector(".empty svg")).not.toBeNull();
  });
  it("Library says it is loading", async () => {
    const el = await mount("re-library", { api: { favorites: never, playlists: never } });
    expect(text(el)).toContain("Loading");
  });
  it("a playlist says it is loading, then that it is empty", async () => {
    const loading = await mount("re-playlist", { api: { playlistItems: never }, item });
    expect(text(loading)).toContain("Loading");
    const empty = await mount("re-playlist", { api: { playlistItems: async () => ({ items: [], total: 0 }) }, item });
    expect(text(empty)).toContain("Nothing here yet.");
  });
  it("album, artist and provider pages say they are loading", async () => {
    for (const [tag, api] of [["re-album", { album: never }], ["re-artist", { artist: never }],
      ["re-music-detail", { item: never, children: never }]] as const) {
      expect(text(await mount(tag, { api, item })), tag).toContain("Loading");
    }
  });
  it("Search says it is searching before the first answer", async () => {
    const model = { kind: "all", query: "abc", loading: true, failed: false, groups: [], services: [] };
    expect(text(await mount("re-search", { model }))).toContain("Searching");
  });
});

describe("pushed pages", () => {
  it("hide the inline queue with the tab they cover (it must not force itself visible)", async () => {
    await import("../src/views/queue-view");
    expect(css("re-queue")).toMatch(/:host\(\[inline\]\) \.sheet \.panel \{ visibility: inherit/);
  });
});

describe("short screens", () => {
  it("shrinks detail covers with the screen height", () => {
    for (const tag of ["re-album", "re-artist", "re-music-detail"]) {
      expect(css(tag), tag).toContain("width: min(240px, 32dvh)");
    }
  });
  it("gives the large title room under the header on compact and short phones", () => {
    const s = layoutStyles.cssText.replace(/\s+/g, " ");
    expect(s).toMatch(/\[layout=compact\]:not\(\[house\]\)\) h1 \{ font-size: 26px; margin: var\(--s3\) 0/);
    expect(s).toMatch(/\[layout=phone\]:not\(\[house\]\)\) h1 \{ font-size: 26px; margin: var\(--s3\) 0/);
  });
});
