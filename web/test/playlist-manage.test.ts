import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, MusicItem } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { playlistChoices, playlistRef } from "../src/views/item-menu";
import type { PlaylistManageSheet } from "../src/views/playlist-manage-sheet";
import { recentPlaylists, rememberPlaylist } from "../src/recent-playlists";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); });

const mp = (over: Partial<MusicItem> = {}) => ({ ref: "spotify:playlist:1", provider: "spotify", kind: "playlist", title: "Mix",
  subtitle: null, art_url: null, playable: true, editable: true, ...over }) as MusicItem;
const sonos = { id: "5", title: "Old", kind: "playlist", service: "Sonos", uri: "u", queueable: true } as MediaItem;
const track = { ref: "spotify:track:1", provider: "spotify", kind: "track", title: "T", playable: true } as MusicItem;
const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];

describe("playlistChoices / playlistRef", () => {
  it("offers Rename and Delete for an editable playlist of a provider that can edit", () => {
    expect(playlistChoices(mp(), ["playlist_edit"])).toEqual(["rename", "delete"]);
  });
  it("offers nothing without playlist_edit, when not editable, or for a track", () => {
    expect(playlistChoices(mp(), [])).toEqual([]);
    expect(playlistChoices(mp({ editable: false }), ["playlist_edit"])).toEqual([]);
    expect(playlistChoices(track, ["playlist_edit"])).toEqual([]);
  });
  it("offers both for a Sonos playlist MediaItem", () => {
    expect(playlistChoices(sonos, [])).toEqual(["rename", "delete"]);
  });
  it("offers nothing for a streaming service's playlist item (Search results)", () => {
    expect(playlistChoices({ ...sonos, service: "Spotify" }, [])).toEqual([]);
  });
  it("refs: the ref itself, or sonos:playlist:<id>", () => {
    expect(playlistRef(mp())).toBe("spotify:playlist:1");
    expect(playlistRef(sonos)).toBe("sonos:playlist:5");
  });
});

async function app(over: Record<string, unknown> = {}) {
  const api = { providers: vi.fn(async () => [{ id: "spotify", capabilities: ["playlist_edit"] }]),
    renamePlaylist: vi.fn(async () => undefined), deletePlaylist: vi.fn(async () => undefined),
    createMusicPlaylist: vi.fn(async () => mp({ ref: "sonos:playlist:9", provider: "sonos", title: "Road trip" })), ...over };
  const el = document.createElement("re-app") as AppRoot;
  document.body.append(el);
  const store = await storeWith(household(group({ queue_position: 2 })));
  store.select("LR");
  el.attach(store as never, {} as never, api as never);
  await el.updateComplete; await tick();
  return { el, api };
}
const more = async (el: AppRoot, detail: MediaItem | MusicItem) => {
  $(el, "main").dispatchEvent(new CustomEvent("more", { detail, bubbles: true, composed: true }));
  await el.updateComplete; await tick(); await el.updateComplete;
};
const menuRow = async (el: AppRoot, label: string) => {
  $$($(el, "re-item-menu"), ".go").find((b) => b.textContent!.trim() === label)!.click();
  await el.updateComplete;
};
const sheet = (el: AppRoot) => $(el, "re-playlist-manage-sheet") as PlaylistManageSheet;
const toast = (el: AppRoot) => ($(el, "re-toast") as never as { message: string }).message;
const submit = async (el: AppRoot, detail: string) => {
  sheet(el).dispatchEvent(new CustomEvent("submit", { detail, bubbles: true, composed: true }));
  await tick(); await tick(); await el.updateComplete;
};

describe("<re-app> manage playlists from the row menu", () => {
  it("Rename opens the sheet with the title and sends the trimmed name", async () => {
    const { el, api } = await app();
    await more(el, mp());
    await menuRow(el, "Rename");
    expect(sheet(el).open).toBe(true);
    expect(sheet(el).mode).toBe("rename");
    expect(sheet(el).value).toBe("Mix");
    await submit(el, "Mix 2");
    expect(api.renamePlaylist).toHaveBeenCalledWith("spotify:playlist:1", "Mix 2");
    expect(toast(el)).toBe("Renamed");
    expect(sheet(el).open).toBe(false);
  });

  it("a Sonos MediaItem renames by sonos:playlist:<id>", async () => {
    const { el, api } = await app();
    await more(el, sonos);
    await menuRow(el, "Rename");
    await submit(el, "New");
    expect(api.renamePlaylist).toHaveBeenCalledWith("sonos:playlist:5", "New");
  });

  it("Delete confirms, deletes, forgets it from recents and toasts", async () => {
    const { el, api } = await app();
    rememberPlaylist("spotify:playlist:1"); rememberPlaylist("other");
    await more(el, mp());
    await menuRow(el, "Delete");
    expect(sheet(el).mode).toBe("delete");
    expect(sheet(el).message).toContain("Spotify library");
    await submit(el, "");
    expect(api.deletePlaylist).toHaveBeenCalledWith("spotify:playlist:1");
    expect(toast(el)).toBe("Deleted");
    expect(recentPlaylists()).toEqual(["other"]);
  });

  it("deleting the open playlist closes its page", async () => {
    const { el } = await app();
    (el as never as { pages: unknown[] }).pages = [{ kind: "music", item: mp() }];
    await el.updateComplete;
    await more(el, mp());
    await menuRow(el, "Delete");
    await submit(el, "");
    expect((el as never as { pages: unknown[] }).pages).toEqual([]);
  });

  it("Edit mode's playlist-changed bumps the Library and forgets a deleted playlist", async () => {
    const { el } = await app();
    rememberPlaylist("spotify:playlist:1");
    (el as never as { pages: unknown[] }).pages = [{ kind: "music", item: mp() }];
    await el.updateComplete;
    const before = (el as never as { libraryRev: number }).libraryRev;
    $(el, "re-music-detail").dispatchEvent(new CustomEvent("playlist-changed",
      { detail: { ref: "spotify:playlist:1", deleted: true }, bubbles: true, composed: true }));
    expect((el as never as { libraryRev: number }).libraryRev).toBe(before + 1);
    expect(recentPlaylists()).toEqual([]);
  });

  it("deleting closes every page that shows the playlist, not only the top one", async () => {
    const { el } = await app();
    const other = mp({ ref: "spotify:playlist:2", title: "Other" });
    (el as never as { pages: unknown[] }).pages = [{ kind: "music", item: mp() }, { kind: "music", item: other }];
    await el.updateComplete;
    await more(el, mp());
    await menuRow(el, "Delete");
    await submit(el, "");
    expect((el as never as { pages: Array<{ item: MusicItem }> }).pages.map((p) => p.item.ref)).toEqual(["spotify:playlist:2"]);
  });

  it("failures toast and leave the page", async () => {
    const { el } = await app({ renamePlaylist: vi.fn(async () => { throw new Error("x"); }),
      deletePlaylist: vi.fn(async () => { throw new Error("x"); }) });
    (el as never as { pages: unknown[] }).pages = [{ kind: "music", item: mp() }];
    await more(el, mp());
    await menuRow(el, "Rename"); await submit(el, "Z");
    expect(toast(el)).toBe("Couldn't rename");
    await more(el, mp());
    await menuRow(el, "Delete"); await submit(el, "");
    expect(toast(el)).toBe("Couldn't delete");
    expect((el as never as { pages: unknown[] }).pages).toHaveLength(1);
  });
});

describe("<re-app> New playlist", () => {
  const ask = async (el: AppRoot) => {
    (el as never as { tab: string }).tab = "books";
    await el.updateComplete;
    $(el, "re-library").dispatchEvent(new CustomEvent("new-playlist", { detail: { provider: "sonos" }, bubbles: true, composed: true }));
    await el.updateComplete;
  };

  it("creates the playlist, toasts, and opens it", async () => {
    const { el, api } = await app();
    await ask(el);
    expect(sheet(el).open).toBe(true);
    expect(sheet(el).mode).toBe("create");
    await submit(el, "Road trip");
    expect(api.createMusicPlaylist).toHaveBeenCalledWith("sonos", "Road trip");
    expect(toast(el)).toBe("Created");
    expect($(el, "re-music-detail")).not.toBeNull();
  });

  it("a failure toasts and opens nothing", async () => {
    const { el } = await app({ createMusicPlaylist: vi.fn(async () => { throw new Error("x"); }) });
    await ask(el);
    await submit(el, "Road trip");
    expect(toast(el)).toBe("Couldn't create");
    expect(el.shadowRoot!.querySelector("re-music-detail")).toBeNull();
  });
});
