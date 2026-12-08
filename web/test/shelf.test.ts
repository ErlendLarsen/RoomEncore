import { afterEach, describe, expect, it, vi } from "vitest";
import type { MusicItem, Shelf } from "@roomencore/client";
import "../src/views/shelf";
import type { ShelfView } from "../src/views/shelf";

const item = (id: string, playable = true): MusicItem => ({
  ref: `apple:album:${id}`, kind: "album", title: `Album ${id}`, playable, browsable: true, editable: false, provider: "apple",
});
const song: MusicItem = { ...item("1"), ref: "apple:track:1", kind: "track", browsable: false };
const shelf: Shelf = { title: "Recently played", provider: "apple", items: [song, item("2", false)] };

async function mount(groupId: string | null) {
  const el = document.createElement("re-shelf") as ShelfView;
  const actions = { playRef: vi.fn(() => "Playing on Kitchen") };
  el.shelf = shelf; el.groupId = groupId; el.actions = actions as never;
  document.body.append(el);
  await el.updateComplete;
  const toasts: string[] = [];
  el.addEventListener("toast", (e) => toasts.push((e as CustomEvent<string>).detail));
  return { el, actions, toasts, tiles: [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.tile")] };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-shelf>", () => {
  it("shows the title and every item", async () => {
    const { el, tiles } = await mount("G1");
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Recently played");
    expect(tiles.map((t) => t.textContent!.trim())).toEqual(["Album 1", "Album 2"]);
  });

  it("plays a playable item now in the current speaker with one tap", async () => {
    const { actions, toasts, tiles } = await mount("G1");
    tiles[0]!.click();
    expect(actions.playRef).toHaveBeenCalledWith("G1", shelf.items[0], "play_now", expect.any(Function));
    expect(toasts).toEqual(["Playing on Kitchen"]);
  });

  it("opens an item it can't play instead", async () => {
    const { el, actions, tiles } = await mount("G1");
    const opened: MusicItem[] = [];
    el.addEventListener("open", (e) => opened.push((e as CustomEvent<MusicItem>).detail));
    tiles[1]!.click();
    expect(actions.playRef).not.toHaveBeenCalled();
    expect(opened).toEqual([shelf.items[1]]);
  });

  it("asks for a speaker when none is chosen", async () => {
    const { actions, toasts, tiles } = await mount(null);
    tiles[0]!.click();
    expect(actions.playRef).not.toHaveBeenCalled();
    expect(toasts).toEqual(["Choose a speaker first"]);
  });
});

describe("shelf rows bleed", () => {
  it("bleed by --bleed, so a pane can turn it off", async () => {
    const { ShelfView } = await import("../src/views/shelf");
    const { ScenesShelf } = await import("../src/views/scenes-shelf");
    for (const C of [ShelfView, ScenesShelf]) {
      const t = [C.styles].flat(3).map((s) => (s as { cssText: string }).cssText).join(" ");
      expect(t).toContain("calc(-1 * var(--bleed, var(--s4)))");
    }
  });
});

describe("<re-shelf> items that open", () => {
  const album = item("3");
  const fav: MusicItem = { ...item("4"), ref: "sonos:album:fav:1", browsable: false, album_ref: "spotify:album:spotify:album:x", provider: "sonos" };

  async function mountOpenable() {
    const el = document.createElement("re-shelf") as ShelfView;
    const actions = { playRef: vi.fn(() => "Playing on Kitchen") };
    el.shelf = { title: "S", provider: "apple", items: [album, fav] }; el.groupId = "G1"; el.actions = actions as never;
    document.body.append(el);
    await el.updateComplete;
    const opened: MusicItem[] = [];
    el.addEventListener("open", (e) => opened.push((e as CustomEvent<MusicItem>).detail));
    const press = (label: string) => el.shadowRoot!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    return { el, actions, opened, press };
  }

  it("opens an album, or a favourite that names one, on tap", async () => {
    const { actions, opened, press } = await mountOpenable();
    press("Open Album 3");
    press("Open Album 4");
    expect(opened).toEqual([album, fav]);
    expect(actions.playRef).not.toHaveBeenCalled();
  });

  it("plays it with the round button on the cover", async () => {
    const { actions, opened, press } = await mountOpenable();
    press("Play Album 4");
    expect(actions.playRef).toHaveBeenCalledWith("G1", fav, "play_now", expect.any(Function));
    expect(opened).toEqual([]);
  });
});
