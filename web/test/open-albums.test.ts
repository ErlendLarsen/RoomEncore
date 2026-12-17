import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, MusicItem } from "@roomencore/client";
import "../src/views/media-row";
import type { MediaRow } from "../src/views/media-row";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import "../src/views/music-detail-view";
import type { MusicDetailView } from "../src/views/music-detail-view";
import { musicChoices } from "../src/views/item-menu";

const fakeStore = () => ({ status: "open", state: null, selectedGroupId: null, subscribe: () => () => {}, stop() {}, start: async () => {} });

const music = (over: Partial<MusicItem> = {}): MusicItem => ({
  ref: "spotify:album:a1", kind: "album", title: "Rumours", playable: true, browsable: true, editable: false, provider: "spotify", ...over,
});
const favourite: MediaItem = { id: "FV:2/1", title: "Fav", subtitle: "Someone", art_url: null, kind: "favorite", service: "Sonos",
  uri: "u:1", metadata: null, queueable: true, album_ref: "spotify:album:spotify:album:x" };

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); });

async function row(item: MediaItem | MusicItem) {
  const el = document.createElement("re-media-row") as MediaRow;
  el.item = item;
  const events: string[] = [];
  for (const n of ["play", "open", "more"]) el.addEventListener(n, () => events.push(n));
  document.body.append(el);
  await el.updateComplete;
  const button = (label: string) => el.shadowRoot!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  return { el, events, button };
}

describe("<re-media-row> that opens", () => {
  it("has a play button beside the menu", async () => {
    const { events, button } = await row(music());
    button("Open Rumours")!.click();
    button("Play Rumours")!.click();
    expect(events).toEqual(["open", "play"]);
  });

  it("opens a Sonos favourite that names its album", async () => {
    const { events, button } = await row(favourite);
    button("Open Fav")!.click();
    button("Play Fav")!.click();
    expect(events).toEqual(["open", "play"]);
  });

  it("has no play button on a song, or on what can't be played", async () => {
    const song = await row(music({ kind: "track", browsable: false }));
    expect(song.el.shadowRoot!.querySelectorAll("button")).toHaveLength(2);
    const artist = await row(music({ kind: "artist", playable: false, title: "Who" }));
    expect(artist.button("Play Who")).toBeNull();
  });

  it("starts no swipe from the play button", async () => {
    const { el, button } = await row(music());
    button("Play Rumours")!.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
    el.shadowRoot!.querySelector(".row")!.dispatchEvent(new PointerEvent("pointermove", { clientX: 120 }));
    expect(el.shadowRoot!.querySelector<HTMLElement>(".under")!.dataset.dir).toBeUndefined();
  });
});

describe("<re-media-row> what it offers", () => {
  const swipe = (el: MediaRow) => {
    const r = el.shadowRoot!.querySelector(".row")!;
    r.dispatchEvent(new PointerEvent("pointerdown", { clientX: 0, clientY: 0, button: 0 }));
    r.dispatchEvent(new PointerEvent("pointermove", { clientX: 120, clientY: 0 }));
    return el.shadowRoot!.querySelector<HTMLElement>(".under")!.dataset.dir;
  };

  it("gives a folder a menu (its pin rows) and no swipe", async () => {
    const { el, button } = await row(music({ kind: "shelf", playable: false, title: "Folder" }));
    expect(button("More for Folder")).not.toBeNull();
    expect(swipe(el)).toBeUndefined();
  });

  it("keeps the menu for an artist, which can be saved", async () => {
    const { button } = await row(music({ kind: "artist", playable: false, title: "Who" }));
    expect(button("More for Who")).not.toBeNull();
  });

  it("gives a station a menu but no swipe", async () => {
    const { el, button } = await row(music({ kind: "station", browsable: false, title: "FM" }));
    expect(button("More for FM")).not.toBeNull();
    expect(swipe(el)).toBeUndefined();
  });

  it("offers only Play now in a station's menu", () => {
    expect(musicChoices(music({ kind: "station" }), ["save", "playlist_edit"])).toEqual(["play_now"]);
  });

  it("has Play only on a station page", async () => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    const station = music({ kind: "station", browsable: false });
    el.api = { item: async () => station, children: async () => ({ items: [], next: null }) } as never;
    el.item = station;
    document.body.append(el);
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; }
    expect([...el.shadowRoot!.querySelectorAll(".actions button")].map((b) => b.textContent!.trim())).toEqual(["Play"]);
  });

  it("loads a folder a page at a time as you scroll, without a playlist note", async () => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    const page = (n: number) => Array.from({ length: 2 }, (_, i) => music({ ref: `s303:track:${n}${i}`, kind: "track", title: `T${n}${i}` }));
    const children = vi.fn(async (_r: string, c?: string) => c ? { items: page(2), next: null } : { items: page(1), next: "50" });
    el.api = { children } as never;
    el.item = music({ ref: "s303:shelf:f", kind: "shelf", playable: false, provider: "s303" });
    document.body.append(el);
    const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; } };
    await settle();
    expect(children.mock.calls.map((c) => c[1])).toEqual([undefined]);
    const rows = () => el.shadowRoot!.querySelectorAll("re-media-row").length;
    expect(rows()).toBe(2);
    const sentinel = el.shadowRoot!.querySelector("re-more")!;
    sentinel.dispatchEvent(new CustomEvent("more", { bubbles: true, composed: true }));
    await settle();
    expect(children.mock.calls.map((c) => c[1])).toEqual([undefined, "50"]);
    expect(rows()).toBe(4);
    expect(el.shadowRoot!.querySelector("re-more")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("playlist");
  });

  it("editing a playlist first loads all of it, so saving works on every row", async () => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    const rowsOf = (n: number) => Array.from({ length: 2 }, (_, i) => music({ ref: `s303:track:${n}${i}`, kind: "track", entry_id: `e${n}${i}` }));
    const children = vi.fn(async (_r: string, c?: string) => c ? { items: rowsOf(2), next: null } : { items: rowsOf(1), next: "50" });
    const list = music({ ref: "s303:playlist:p", kind: "playlist", provider: "s303", editable: true });
    el.api = { children, item: vi.fn(async () => list) } as never;
    el.item = list;
    document.body.append(el);
    const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; } };
    await settle();
    expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(2);
    el.shadowRoot!.querySelector<HTMLButtonElement>("button.edit")!.click();
    await settle();
    expect(children.mock.calls.map((c) => c[1])).toEqual([undefined, "50"]);
    expect(el.shadowRoot!.querySelectorAll(".erow")).toHaveLength(4);
    expect(el.shadowRoot!.querySelector("re-more")).toBeNull();
  });

  it("an album shows whole, with no sentinel", async () => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    const children = vi.fn(async (_r: string, c?: string) => ({ items: [music({ ref: `x:track:${c ?? 0}`, kind: "track" })], next: c ? null : "50" }));
    el.api = { children, item: vi.fn(async () => music({ ref: "s303:album:a", kind: "album" })) } as never;
    el.item = music({ ref: "s303:album:a", kind: "album", provider: "s303" });
    document.body.append(el);
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; }
    expect(children.mock.calls.map((c) => c[1])).toEqual([undefined, "50"]);
    expect(el.shadowRoot!.querySelector("re-more")).toBeNull();
  });
});

describe("<re-app> opening albums", () => {
  const settle = async (el: AppRoot) => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };
  async function mount() {
    const el = document.createElement("re-app") as AppRoot;
    document.body.append(el);
    await el.updateComplete;
    const api = { providers: vi.fn(async () => []), item: vi.fn(async () => music()), children: vi.fn(async () => ({ items: [], next: null })) };
    el.attach(fakeStore() as never, null, api as never);
    await settle(el);
    return { el, api };
  }
  const open = async (el: AppRoot, selector: string, detail: unknown) => {
    el.shadowRoot!.querySelector(selector)!.dispatchEvent(new CustomEvent("open", { detail, bubbles: true, composed: true }));
    await settle(el);
  };

  it("shows the Spotify album behind a favourite", async () => {
    const { el, api } = await mount();
    await open(el, "main", favourite);
    expect(el.shadowRoot!.querySelector("re-album")).toBeNull();
    expect(api.children).toHaveBeenCalledWith(favourite.album_ref, undefined);
  });

  it("reloads the library after a service is added or removed", async () => {
    const { el } = await mount();
    [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("nav button")].find((b) => b.textContent!.includes("Library"))!.click();
    await settle(el);
    const rev = () => (el.shadowRoot!.querySelector("re-library") as unknown as { rev: number }).rev;
    for (const [tag, n] of [["re-add-service", 1], ["re-accounts", 2]] as const) {
      el.shadowRoot!.querySelector(tag)!.dispatchEvent(new CustomEvent("changed"));
      await settle(el);
      expect(rev()).toBe(n);
    }
  });

  it("opens Add a service from Music accounts", async () => {
    const { el } = await mount();
    el.shadowRoot!.querySelector("re-accounts")!.dispatchEvent(new CustomEvent("add-service"));
    await settle(el);
    expect(el.shadowRoot!.querySelector("re-add-service")!.hasAttribute("open")).toBe(true);
  });

  it("stacks an album opened from an opened page", async () => {
    const { el } = await mount();
    await open(el, "main", music({ ref: "spotify:shelf:g", kind: "shelf", playable: false }));
    await open(el, ".push re-music-detail", music());
    expect(el.shadowRoot!.querySelectorAll(".push re-music-detail")).toHaveLength(2);
  });
});
