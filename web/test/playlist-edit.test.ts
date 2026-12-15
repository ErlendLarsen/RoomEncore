import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Group, type MusicItem } from "@roomencore/client";
import { PlaylistEdit } from "../src/playlist-edit";
import "../src/views/music-detail-view";
import type { MusicDetailView } from "../src/views/music-detail-view";

const track = (n: number, snap = "s1"): MusicItem => ({
  ref: `fake:track:t${n}`, kind: "track", title: `T${n}`, playable: true, browsable: false, editable: false,
  provider: "fake", entry_id: `${n}@${snap}`,
});
const playlist = (editable: boolean): MusicItem => ({
  ref: "fake:playlist:p1", kind: "playlist", title: "Mix", playable: true, browsable: true, editable, provider: "fake",
});
const group = { id: "g1", name: "Kitchen" } as Group;
const flush = async (el: { updateComplete: Promise<boolean> }) => {
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; }
};

afterEach(() => { document.body.innerHTML = ""; });

describe("PlaylistEdit", () => {
  it("move reorders entries and result gives the new order", () => {
    const e = new PlaylistEdit([track(0), track(1), track(2)]);
    e.move(2, 0);
    expect(e.entries.map((t) => t.title)).toEqual(["T2", "T0", "T1"]);
    expect(e.result()).toEqual({ order: ["2@s1", "0@s1", "1@s1"], removed: [] });
  });

  it("remove drops an entry and lists it as removed", () => {
    const e = new PlaylistEdit([track(0), track(1), track(2)]);
    e.remove(1);
    expect(e.entries.map((t) => t.title)).toEqual(["T0", "T2"]);
    expect(e.result()).toEqual({ order: ["0@s1", "2@s1"], removed: ["1@s1"] });
  });

  it("ignores moves out of range", () => {
    const e = new PlaylistEdit([track(0), track(1)]);
    e.move(0, -1); e.move(1, 2);
    expect(e.result().order).toEqual(["0@s1", "1@s1"]);
  });
});

function api(over: Record<string, unknown> = {}, editable = true) {
  return {
    item: vi.fn(async () => playlist(editable)),
    children: vi.fn(async () => ({ items: [track(0), track(1), track(2)], next: null })),
    removeFromPlaylist: vi.fn(async () => undefined),
    renamePlaylist: vi.fn(async () => undefined),
    deletePlaylist: vi.fn(async () => undefined),
    reorderPlaylist: vi.fn(async () => undefined),
    ...over,
  };
}

async function detail(a: ReturnType<typeof api>) {
  const el = document.createElement("re-music-detail") as MusicDetailView;
  el.api = a as never; el.actions = { playRef: vi.fn(() => "Playing") } as never; el.group = group;
  el.item = playlist(true);
  const toasts: unknown[] = [];
  el.addEventListener("toast", (e) => toasts.push((e as CustomEvent).detail));
  document.body.append(el);
  await flush(el);
  return { el, toasts };
}
const q = (el: MusicDetailView, s: string) => el.shadowRoot!.querySelector<HTMLButtonElement>(s);
const qa = (el: MusicDetailView, s: string) => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(s)];

describe("<re-music-detail>", () => {
  it("loads the item and its children by ref", async () => {
    const a = api();
    const { el } = await detail(a);
    expect(a.item).toHaveBeenCalledWith("fake:playlist:p1");
    expect(a.children).toHaveBeenCalledWith("fake:playlist:p1", undefined);
    expect(qa(el, "re-media-row")).toHaveLength(3);
  });

  it("has no Edit button for a playlist that is not editable", async () => {
    const { el } = await detail(api({}, false));
    expect(q(el, ".edit")).toBeNull();
  });

  it("save sends remove, then reorder with the fresh entry ids", async () => {
    const after = { items: [track(0, "s2"), track(2, "s2")].map((t, i) => ({ ...t, entry_id: `${i}@s2` })), next: null };
    const a = api();
    const { el } = await detail(a);
    q(el, ".edit")!.click(); await flush(el);
    qa(el, ".remove")[1]!.click(); await flush(el);
    qa(el, ".up")[1]!.click(); await flush(el);
    a.children.mockResolvedValueOnce(after);
    q(el, ".done")!.click(); await flush(el);
    expect(a.removeFromPlaylist).toHaveBeenCalledWith("fake:playlist:p1", ["1@s1"]);
    expect(a.reorderPlaylist).toHaveBeenCalledWith("fake:playlist:p1", ["1@s2", "0@s2"]);
    expect(a.removeFromPlaylist.mock.invocationCallOrder[0]).toBeLessThan(a.reorderPlaylist.mock.invocationCallOrder[0]!);
  });

  it("a 409 playlist_changed reloads the list and says so", async () => {
    const a = api({ reorderPlaylist: vi.fn(async () => { throw new ApiError(409, "playlist_changed"); }) });
    const { el, toasts } = await detail(a);
    q(el, ".edit")!.click(); await flush(el);
    qa(el, ".up")[1]!.click(); await flush(el);
    const before = a.children.mock.calls.length;
    q(el, ".done")!.click(); await flush(el);
    expect(a.children.mock.calls.length).toBeGreaterThan(before);
    expect(toasts).toContain("Playlist changed elsewhere — reloaded");
    expect(q(el, ".done")).toBeNull();
  });
});

describe("<re-music-detail> long lists", () => {
  const paged = () => api({
    children: vi.fn(async (_ref: string, cursor?: string) =>
      cursor ? { items: [track(1)], next: null } : { items: [track(0)], next: "50" }),
  });
  const mount = async (a: ReturnType<typeof api>, kind: string) => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    el.api = a as never; el.group = group; el.item = { ...playlist(false), kind } as MusicItem;
    document.body.append(el);
    await flush(el);
    return el;
  };

  it("loads every page of an album", async () => {
    const a = paged();
    const el = await mount(a, "album");
    expect(a.children.mock.calls.map((c: unknown[]) => c[1])).toEqual([undefined, "50"]);
    expect(qa(el, "re-media-row")).toHaveLength(2);
  });

  it("leaves a playlist at its first page", async () => {
    const a = paged();
    const el = await mount(a, "playlist");
    expect(a.children).toHaveBeenCalledTimes(1);
    expect(qa(el, "re-media-row")).toHaveLength(1);
  });
});

describe("<re-music-detail> genre shelf", () => {
  const genre: MusicItem = { ref: "spotify:shelf:pop", kind: "shelf", title: "Pop", playable: false, browsable: true, editable: false, provider: "spotify" };
  const mount = async (a: Record<string, unknown>) => {
    const el = document.createElement("re-music-detail") as MusicDetailView;
    el.api = a as never; el.actions = { playRef: vi.fn() } as never; el.group = group; el.item = genre;
    document.body.append(el);
    await flush(el);
    return el;
  };

  it("opens through children without asking item, which a shelf does not support", async () => {
    const a = api({ item: vi.fn(async () => { throw new ApiError(501, "not_supported", "no"); }) });
    const el = await mount(a);
    expect(a.item).not.toHaveBeenCalled();
    expect(a.children).toHaveBeenCalledWith("spotify:shelf:pop", undefined);
    expect(qa(el, "re-media-row").length).toBe(3);
    expect(el.shadowRoot!.textContent).toContain("Pop");
    expect(q(el, ".primary")).toBeNull();
  });

  it("an empty category shows the empty state", async () => {
    const el = await mount(api({ children: vi.fn(async () => ({ items: [], next: null })) }));
    expect(el.shadowRoot!.textContent).toContain("Nothing here yet.");
  });
});

describe("<re-music-detail> manage in Edit mode", () => {
  const typeName = async (el: MusicDetailView, v: string) => {
    const i = q(el, "input.name") as unknown as HTMLInputElement;
    i.value = v; i.dispatchEvent(new Event("input")); await flush(el);
  };
  const events = (el: MusicDetailView) => {
    const out: Array<[string, unknown]> = [];
    for (const n of ["playlist-changed", "back"]) el.addEventListener(n, (e) => out.push([n, (e as CustomEvent).detail]));
    return out;
  };

  it("Done renames once, before the other changes; Cancel sends nothing", async () => {
    const a = api();
    const { el } = await detail(a);
    const ev = events(el);
    q(el, ".edit")!.click(); await flush(el);
    expect((q(el, "input.name") as unknown as HTMLInputElement).value).toBe("Mix");
    await typeName(el, " Mix 2 ");
    qa(el, ".remove")[0]!.click(); await flush(el);
    q(el, ".cancel")!.click(); await flush(el);
    expect(a.renamePlaylist).not.toHaveBeenCalled();
    expect(a.removeFromPlaylist).not.toHaveBeenCalled();
    q(el, ".edit")!.click(); await flush(el);
    await typeName(el, " Mix 2 ");
    qa(el, ".remove")[0]!.click(); await flush(el);
    q(el, ".done")!.click(); await flush(el);
    expect(a.renamePlaylist).toHaveBeenCalledTimes(1);
    expect(a.renamePlaylist).toHaveBeenCalledWith("fake:playlist:p1", "Mix 2");
    expect(a.renamePlaylist.mock.invocationCallOrder[0]).toBeLessThan(a.removeFromPlaylist.mock.invocationCallOrder[0]!);
    expect(ev).toContainEqual(["playlist-changed", { ref: "fake:playlist:p1", deleted: false }]);
  });

  it("an unchanged name sends no rename", async () => {
    const a = api();
    const { el } = await detail(a);
    q(el, ".edit")!.click(); await flush(el);
    qa(el, ".remove")[0]!.click(); await flush(el);
    q(el, ".done")!.click(); await flush(el);
    expect(a.renamePlaylist).not.toHaveBeenCalled();
  });

  it("a name of only spaces disables Done", async () => {
    const { el } = await detail(api());
    q(el, ".edit")!.click(); await flush(el);
    await typeName(el, "   ");
    expect(q(el, ".done")!.disabled).toBe(true);
  });

  it("a failed rename toasts and stays in Edit mode", async () => {
    const a = api({ renamePlaylist: vi.fn(async () => { throw new Error("x"); }) });
    const { el, toasts } = await detail(a);
    q(el, ".edit")!.click(); await flush(el);
    await typeName(el, "New");
    q(el, ".done")!.click(); await flush(el);
    expect(toasts).toContain("Couldn't rename");
    expect(q(el, ".done")).not.toBeNull();
    expect(a.removeFromPlaylist).not.toHaveBeenCalled();
  });

  it("Delete playlist asks first; Keep sends nothing", async () => {
    const a = api();
    const { el } = await detail(a);
    q(el, ".edit")!.click(); await flush(el);
    q(el, ".delete")!.click(); await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Delete this playlist?");
    q(el, ".keep")!.click(); await flush(el);
    expect(a.deletePlaylist).not.toHaveBeenCalled();
    expect(el.shadowRoot!.textContent).not.toContain("Delete this playlist?");
  });

  it("confirming Delete deletes, fires playlist-changed and back", async () => {
    const a = api();
    const { el } = await detail(a);
    const ev = events(el);
    q(el, ".edit")!.click(); await flush(el);
    q(el, ".delete")!.click(); await flush(el);
    q(el, ".confirm")!.click(); await flush(el);
    expect(a.deletePlaylist).toHaveBeenCalledWith("fake:playlist:p1");
    expect(ev).toEqual([["playlist-changed", { ref: "fake:playlist:p1", deleted: true }], ["back", null]]);
  });

  it("a failed delete toasts and stays", async () => {
    const a = api({ deletePlaylist: vi.fn(async () => { throw new Error("x"); }) });
    const { el, toasts } = await detail(a);
    const ev = events(el);
    q(el, ".edit")!.click(); await flush(el);
    q(el, ".delete")!.click(); await flush(el);
    q(el, ".confirm")!.click(); await flush(el);
    expect(toasts).toContain("Couldn't delete");
    expect(ev).toEqual([]);
  });

  it("a non-editable playlist says so; an album does not", async () => {
    const { el } = await detail(api({}, false));
    expect(el.shadowRoot!.textContent).toContain("You can't edit this playlist.");
    const alb = document.createElement("re-music-detail") as MusicDetailView;
    alb.api = api({ item: vi.fn(async () => ({ ...playlist(false), kind: "album" })) }) as never;
    alb.item = { ...playlist(false), kind: "album" } as MusicItem;
    document.body.append(alb); await flush(alb);
    expect(alb.shadowRoot!.textContent).not.toContain("You can't edit");
  });

  it("Spotify Edit mode warns about duplicates and uses the unfollow wording", async () => {
    const sp = { ...playlist(true), provider: "spotify", ref: "spotify:playlist:1" } as MusicItem;
    const a = api({ item: vi.fn(async () => sp) });
    const el = document.createElement("re-music-detail") as MusicDetailView;
    el.api = a as never; el.item = sp; document.body.append(el); await flush(el);
    q(el, ".edit")!.click(); await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Removing a song removes every copy of it.");
    q(el, ".delete")!.click(); await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Spotify library");
  });
});
