import { afterEach, describe, expect, it, vi } from "vitest";
import type { Group, MediaItem } from "@roomencore/client";
import "../src/views/album-view";
import type { AlbumView } from "../src/views/album-view";
import type { MediaRow } from "../src/views/media-row";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";

afterEach(() => { document.body.innerHTML = ""; });

const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "a1", title: "Rumours", subtitle: "Fleetwood Mac", art_url: null, kind: "album", service: "Apple Music",
    uri: "album:a1", metadata: "<DIDL/>", queueable: true, ...over });
const tracks = [1, 2, 3].map((n) => item({ id: `t${n}`, title: `Track ${n}`, kind: "track", uri: `track:${n}`, metadata: `m${n}` }));
const group = { id: "g1", name: "Kitchen" } as Group;

async function open(api: { album: ReturnType<typeof vi.fn> }, over: Partial<MediaItem> = {}) {
  const playItem = vi.fn(() => "toast text");
  const el = document.createElement("re-album") as AlbumView;
  el.api = api as never; el.actions = { playItem } as never; el.group = group; el.item = item(over);
  const toasts: string[] = [];
  el.addEventListener("toast", (e) => toasts.push((e as CustomEvent<string>).detail));
  document.body.append(el);
  await vi.waitFor(() => expect(api.album).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
  return { el, playItem, toasts };
}
const q = (el: AlbumView, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const btn = (el: AlbumView, label: string) =>
  [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".actions button")].find((b) => b.textContent!.trim() === label)!;

describe("<re-album>", () => {
  it("loads the album once and lists its tracks", async () => {
    const api = { album: vi.fn(async () => ({ album: item({ uri: "" }), tracks })) };
    const { el } = await open(api);
    el.requestUpdate(); await el.updateComplete;
    expect(api.album).toHaveBeenCalledTimes(1);
    expect(api.album).toHaveBeenCalledWith("Apple Music", "a1");
    expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(3);
    expect(q(el, "h2").textContent).toBe("Rumours");
  });

  it("Play, Play next and Add to queue use the item the view was opened with", async () => {
    const api = { album: vi.fn(async () => ({ album: item({ uri: "", queueable: false }), tracks })) };
    const { el, playItem, toasts } = await open(api);
    btn(el, "Play").click();
    btn(el, "Play next").click();
    btn(el, "Add to queue").click();
    expect(playItem.mock.calls.map((c: unknown[]) => [c[0], (c[1] as MediaItem).uri, c[2]])).toEqual([
      ["g1", "album:a1", "play_now"], ["g1", "album:a1", "next"], ["g1", "album:a1", "end"]]);
    expect(toasts).toEqual(["toast text", "toast text", "toast text"]);
  });

  it("tapping track 3 plays that track now", async () => {
    const api = { album: vi.fn(async () => ({ album: item(), tracks })) };
    const { el, playItem } = await open(api);
    el.shadowRoot!.querySelectorAll<MediaRow>("re-media-row")[2]!.dispatchEvent(
      new CustomEvent("play", { detail: tracks[2], bubbles: true, composed: true }));
    expect(playItem).toHaveBeenCalledWith("g1", tracks[2], "play_now", expect.any(Function));
  });

  it("a failed load shows a retry line, and Try again loads again", async () => {
    const api = { album: vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue({ album: item(), tracks }) };
    const { el } = await open(api);
    expect(q(el, ".note").textContent).toContain("Couldn't load this album");
    q(el, ".retry").click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll("re-media-row")).toHaveLength(3));
    expect(api.album).toHaveBeenCalledTimes(2);
  });

  it("Back asks the owner to close", async () => {
    const api = { album: vi.fn(async () => ({ album: item(), tracks })) };
    const { el } = await open(api);
    const back = vi.fn(); el.addEventListener("back", back);
    q(el, ".back").click();
    expect(back).toHaveBeenCalled();
  });
});

describe("<re-app> pushed views", () => {
  it("an album row opens the view over the tab, and Back returns", async () => {
    const el = document.createElement("re-app") as AppRoot;
    document.body.append(el);
    const store = { status: "open", state: null, selectedGroupId: null, subscribe: () => () => {}, stop() {}, start: async () => {}, select() {} };
    el.attach(store as never, null, { album: async () => ({ album: item(), tracks }) } as never);
    await el.updateComplete;
    el.shadowRoot!.querySelector("main")!.dispatchEvent(new CustomEvent("open", { detail: item(), bubbles: true, composed: true }));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-album")).not.toBeNull();
    el.shadowRoot!.querySelector("re-album")!.dispatchEvent(new CustomEvent("back"));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-album")).toBeNull();
  });
});
