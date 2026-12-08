import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, MusicItem } from "@roomencore/client";
import "../src/views/media-row";
import type { MediaRow } from "../src/views/media-row";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";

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

  it("stacks an album opened from an opened page", async () => {
    const { el } = await mount();
    await open(el, "main", music({ ref: "spotify:shelf:g", kind: "shelf", playable: false }));
    await open(el, ".push re-music-detail", music());
    expect(el.shadowRoot!.querySelectorAll(".push re-music-detail")).toHaveLength(2);
  });
});
