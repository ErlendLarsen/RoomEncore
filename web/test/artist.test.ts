import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtistPage, Group, MusicItem } from "@roomencore/client";
import "../src/views/artist-view";
import type { ArtistView } from "../src/views/artist-view";

afterEach(() => { document.body.innerHTML = ""; });

const music = (kind: string, id: string, title: string, over: Partial<MusicItem> = {}): MusicItem =>
  ({ ref: `spotify:${kind}:${id}`, kind, title, playable: true, browsable: kind !== "track", editable: false, provider: "spotify", ...over });
const artist = music("artist", "ar1", "Ada", { playable: false });
const page = (over: Partial<ArtistPage> = {}): ArtistPage => ({
  artist, top: [music("track", "t1", "Hit")],
  sections: [{ title: "Singles", items: [music("album", "s1", "Single")] }, { title: "Albums", items: [music("album", "a1", "Album")] }],
  ...over,
});
const group = { id: "g1", name: "Kitchen" } as Group;
const settle = async (el: ArtistView) => { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };

async function open(load: () => Promise<ArtistPage>) {
  const api = { artist: vi.fn(load) };
  const playRef = vi.fn(() => "toast text");
  const el = document.createElement("re-artist") as ArtistView;
  el.api = api; el.actions = { playRef } as never; el.group = group; el.item = artist;
  document.body.append(el);
  await settle(el);
  return { el, api, playRef };
}
const headings = (el: ArtistView) => [...el.shadowRoot!.querySelectorAll("h3")].map((h) => h.textContent);
const rows = (el: ArtistView) => [...el.shadowRoot!.querySelectorAll<HTMLElement & { item: MusicItem }>("re-media-row")];
const listen = (el: ArtistView, name: string) => {
  const seen: unknown[] = [];
  el.addEventListener(name, (e) => seen.push((e as CustomEvent).detail));
  return seen;
};

describe("<re-artist>", () => {
  it("shows the name, then top songs, singles and albums", async () => {
    const { el, api } = await open(async () => page());
    expect(api.artist).toHaveBeenCalledWith("spotify:artist:ar1");
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Ada");
    expect(headings(el)).toEqual(["Top songs", "Singles", "Albums"]);
    expect(rows(el).map((r) => r.item.title)).toEqual(["Hit", "Single", "Album"]);
  });

  it("has no Top songs heading without top songs", async () => {
    const { el } = await open(async () => page({ top: [] }));
    expect(headings(el)).toEqual(["Singles", "Albums"]);
  });

  it("says so when there is nothing at all", async () => {
    const { el } = await open(async () => page({ top: [], sections: [] }));
    expect(headings(el)).toEqual([]);
    expect(el.shadowRoot!.textContent).toContain("Nothing here yet.");
  });

  it("keeps the opened item's name and picture when the answer has none", async () => {
    const api = { artist: vi.fn(async () => page({ artist: { ...artist, title: "", art_url: null } })) };
    const el = document.createElement("re-artist") as ArtistView;
    el.api = api; el.item = { ...artist, art_url: "http://x/a.jpg" };
    document.body.append(el);
    await settle(el);
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Ada");
    expect(el.shadowRoot!.querySelector(".cover img")!.getAttribute("src")).toContain("a.jpg");
  });

  it("offers a retry when loading fails", async () => {
    let fail = true;
    const { el, api } = await open(async () => { if (fail) throw new Error("x"); return page(); });
    expect(el.shadowRoot!.textContent).toContain("Couldn't load this.");
    fail = false;
    const retry = el.shadowRoot!.querySelector<HTMLElement>(".retry")!;
    expect(retry.textContent).toBe("Try again");
    retry.click();
    await settle(el);
    expect(api.artist).toHaveBeenCalledTimes(2);
    expect(headings(el)).toEqual(["Top songs", "Singles", "Albums"]);
  });

  it("plays, plays next and queues a top song", async () => {
    const { el, playRef } = await open(async () => page());
    const toasts = listen(el, "toast");
    const song = rows(el)[0]!;
    for (const name of ["play", "next", "end"]) song.dispatchEvent(new CustomEvent(name, { detail: song.item }));
    expect(playRef.mock.calls.map((c: unknown[]) => c[2])).toEqual(["play_now", "next", "end"]);
    expect(toasts).toEqual(["toast text", "toast text", "toast text"]);
  });

  it.each(["provider_auth_expired", "provider_not_connected"])("asks to relink on %s", async (code) => {
    const el = document.createElement("re-artist") as ArtistView;
    el.api = { artist: vi.fn(async () => { throw Object.assign(new Error("x"), { code }); }) };
    el.item = artist;
    const asked = listen(el, "link-service");
    document.body.append(el);
    await settle(el);
    expect(asked).toHaveLength(1);
    expect(el.shadowRoot!.textContent).toContain("Couldn't load this.");
  });

  it("does not ask to relink for another failure, or after it was closed", async () => {
    const api = { artist: vi.fn(async () => { throw Object.assign(new Error("x"), { code: "service_error" }); }) };
    const el = document.createElement("re-artist") as ArtistView;
    el.api = api; el.item = artist;
    const asked = listen(el, "link-service");
    document.body.append(el);
    await settle(el);
    api.artist.mockImplementation(async () => { throw Object.assign(new Error("x"), { code: "provider_auth_expired" }); });
    el.shadowRoot!.querySelector<HTMLElement>(".retry")!.click();
    el.remove();
    await settle(el);
    expect(asked).toEqual([]);
  });

  it("prefers the tapped item's name over the page's", async () => {
    const { el } = await open(async () => page({ artist: { ...artist, title: "Someone Else" } }));
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Ada");
  });

  it("tapping a release fires open, and Back fires back", async () => {
    const { el } = await open(async () => page());
    const opened = listen(el, "open"), backs = listen(el, "back");
    rows(el)[1]!.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect((opened[0] as MusicItem).ref).toBe("spotify:album:s1");
    el.shadowRoot!.querySelector<HTMLElement>(".back")!.click();
    expect(backs).toHaveLength(1);
  });
});
