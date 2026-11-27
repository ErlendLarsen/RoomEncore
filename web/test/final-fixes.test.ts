import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, MusicItem, SearchGroup } from "@roomencore/client";
import { SearchModel } from "../src/search-model";
import "../src/views/media-row";
import "../src/views/search-view";
import "../src/views/now-playing";
import "../src/views/services-sheet";
import type { MediaRow } from "../src/views/media-row";
import type { SearchView } from "../src/views/search-view";
import type { NowPlaying } from "../src/views/now-playing";
import type { ServicesSheet } from "../src/views/services-sheet";
import { group } from "./fixtures";

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "1", title: "Dreams", subtitle: "Fleetwood Mac", art_url: null, kind: "track", service: "Apple Music",
    uri: "u:1", metadata: null, queueable: true, ...over });

describe("media row", () => {
  it("a pointercancel resets the row without emitting", async () => {
    const el = document.createElement("re-media-row") as MediaRow;
    el.item = item();
    document.body.append(el);
    await el.updateComplete;
    const fired: string[] = [];
    for (const t of ["next", "end"]) el.addEventListener(t, () => fired.push(t));
    const r = el.shadowRoot!.querySelector<HTMLElement>(".row")!;
    const ev = (type: string, x: number) => r.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 0, button: 0, bubbles: true }));
    ev("pointerdown", 100); ev("pointermove", 150); ev("pointermove", 220); ev("pointercancel", 220);
    expect(fired).toEqual([]);
    expect(r.style.transform).toBe("");
    expect(r.hasAttribute("data-drag")).toBe(false);
  });
});

describe("search", () => {
  it("an empty section with no error renders no bare header", async () => {
    const el = document.createElement("re-search") as SearchView;
    const mi = { ref: "apple_music:track:1", kind: "track", title: "Dreams", subtitle: null, art_url: null,
      duration_s: null, playable: true, browsable: false, editable: false, provider: "apple_music" } as unknown as MusicItem;
    el.model = { groups: [{ provider: "spotify", name: "Spotify", status: "ok", sections: {} },
      { provider: "apple_music", name: "Apple Music", status: "ok", sections: { track: [mi] } }],
      loading: false, failed: false, query: "dre", kind: "all" } as never;
    document.body.append(el);
    await el.updateComplete;
    expect([...el.shadowRoot!.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Apple Music"]);
  });

  it("refresh re-runs the current query at once, and not when empty", () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    const api = { searchAll: (q: string) => { calls.push(q); return new Promise<SearchGroup[]>(() => {}); } };
    const m = new SearchModel(api, () => {});
    m.setQuery("dre"); vi.advanceTimersByTime(300);
    m.refresh();
    expect(calls).toEqual(["dre", "dre"]);
    m.setQuery(""); m.refresh();
    expect(calls).toHaveLength(2);
  });
});

describe("now playing more menu", () => {
  const menuIds = async (uri: string | null) => {
    const el = document.createElement("re-now-playing") as NowPlaying;
    el.group = group({ queue_position: 0, track: { ...group().track!, uri } });
    document.body.append(el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-more]")!.click();
    await el.updateComplete;
    const m = el.shadowRoot!.querySelector("re-player-menu") as HTMLElement & { updateComplete: Promise<unknown> };
    await m.updateComplete;
    return [...m.shadowRoot!.querySelectorAll("[data-menu]")].map((b) => b.getAttribute("data-menu"));
  };
  it("offers Add to playlist for a queue track", async () => { expect(await menuIds("x-sonos-spotify:abc")).toContain("playlist"); });
  it.each(["x-sonosapi-stream:s1", "x-rincon-mp3radio://a", "aac://a", "x-rincon-stream:RINCON_1",
    "x-sonos-htastream:RINCON_1:spdif", "x-sonosapi-hls-static:x", "hls-radio://x", null])(
    "still opens, without Add to playlist, while %s plays", async (uri) => {
      const ids = await menuIds(uri);
      expect(ids).not.toContain("playlist");
      expect(ids).toContain("crossfade");
    });
});

describe("services sheet", () => {
  it("shows the catalogue as Built in, not Linked", async () => {
    const el = document.createElement("re-services") as ServicesSheet;
    el.api = { musicServices: async () => [{ name: "Apple Music", kind: "catalogue", linked: true }] } as never;
    document.body.append(el);
    el.open = true;
    await el.updateComplete; await new Promise((r) => setTimeout(r, 0)); await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain("Built in");
    expect(el.shadowRoot!.textContent).not.toContain("Linked");
  });
});
