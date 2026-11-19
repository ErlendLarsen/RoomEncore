import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, SearchSection } from "@roomencore/client";
import { SearchModel } from "../src/search-model";
import "../src/views/media-row";
import "../src/views/search-view";
import type { MediaRow } from "../src/views/media-row";
import type { SearchView } from "../src/views/search-view";

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

const item = (over: Partial<MediaItem> = {}): MediaItem =>
  ({ id: "1", title: "Dreams", subtitle: "Fleetwood Mac", art_url: null, kind: "track", service: "Apple Music",
    uri: "u:1", metadata: null, queueable: true, ...over });
const section = (title: string): SearchSection => ({ service: "Apple Music", items: [item({ title })] });

function deferredApi() {
  const calls: Array<{ q: string; kinds?: string[]; signal?: AbortSignal; resolve: (s: SearchSection[]) => void }> = [];
  const api = { search: (q: string, kinds?: string[], _l?: number, signal?: AbortSignal) =>
    new Promise<SearchSection[]>((resolve) => calls.push({ q, kinds, signal, resolve })) };
  return { api, calls };
}

describe("SearchModel", () => {
  it("only the newest answer renders", async () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("dr"); vi.advanceTimersByTime(300);
    m.setQuery("dre"); vi.advanceTimersByTime(300);
    expect(calls.map((c) => c.q)).toEqual(["dr", "dre"]);
    expect(calls[0]!.signal!.aborted).toBe(true);
    calls[1]!.resolve([section("dre")]);
    await vi.advanceTimersByTimeAsync(0);
    calls[0]!.resolve([section("dr")]); // the stale answer arrives last
    await vi.advanceTimersByTimeAsync(0);
    expect(m.sections[0]!.items[0]!.title).toBe("dre");
    expect(m.loading).toBe(false);
  });

  it("waits 300 ms and ignores 1 character", () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("d"); vi.advanceTimersByTime(1000);
    expect(calls).toHaveLength(0);
    m.setQuery("dre"); vi.advanceTimersByTime(299);
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(calls).toHaveLength(1);
  });

  it("a kind chip searches again at once with that kind", () => {
    vi.useFakeTimers();
    const { api, calls } = deferredApi();
    const m = new SearchModel(api, () => {});
    m.setQuery("dre"); vi.advanceTimersByTime(300);
    m.setKind("album");
    expect(calls.at(-1)!.kinds).toEqual(["album"]);
  });
});

async function row(it: MediaItem) {
  const el = document.createElement("re-media-row") as MediaRow;
  el.item = it;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const swipe = (el: MediaRow, dx: number) => {
  const r = el.shadowRoot!.querySelector(".row")!;
  const ev = (type: string, x: number) => r.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 0, button: 0, bubbles: true }));
  ev("pointerdown", 100); ev("pointermove", 100 + dx / 2); ev("pointermove", 100 + dx); ev("pointerup", 100 + dx);
};

describe("<re-media-row>", () => {
  it("a station has no swipe actions", async () => {
    const el = await row(item({ kind: "station", queueable: false }));
    const fired: string[] = [];
    for (const t of ["next", "end"]) el.addEventListener(t, () => fired.push(t));
    swipe(el, 120); swipe(el, -120);
    expect(fired).toEqual([]);
  });

  it("swipes right for next and left for end", async () => {
    const el = await row(item());
    const fired: string[] = [];
    for (const t of ["next", "end"]) el.addEventListener(t, () => fired.push(t));
    swipe(el, 120); swipe(el, -120);
    expect(fired).toEqual(["next", "end"]);
  });

  it("an album opens on tap instead of playing", async () => {
    const el = await row(item({ kind: "album" }));
    const fired: string[] = [];
    for (const t of ["open", "play"]) el.addEventListener(t, () => fired.push(t));
    el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect(fired).toEqual(["open"]);
  });

  it("a service playlist opens on tap; a Sonos playlist still plays", async () => {
    for (const [service, want] of [["Spotify", "open"], ["Sonos", "play"]] as const) {
      const el = await row(item({ kind: "playlist", service }));
      const fired: string[] = [];
      for (const t of ["open", "play"]) el.addEventListener(t, () => fired.push(t));
      el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
      expect(fired).toEqual([want]);
    }
  });

  it("a track plays on tap", async () => {
    const el = await row(item());
    let played = false;
    el.addEventListener("play", () => { played = true; });
    el.shadowRoot!.querySelector<HTMLElement>(".main")!.click();
    expect(played).toBe(true);
  });
});

describe("<re-search>", () => {
  const view = async (sections: SearchSection[]) => {
    const el = document.createElement("re-search") as SearchView;
    el.model = { sections, loading: false, failed: false, query: "dre", kind: "all" } as never;
    document.body.append(el);
    await el.updateComplete;
    return el;
  };

  it("relink becomes a Link Spotify row that asks for the services sheet", async () => {
    const el = await view([{ service: "Spotify", items: [], error: "relink" }]);
    let detail: unknown;
    el.addEventListener("link-service", (e) => { detail = (e as CustomEvent).detail; });
    el.shadowRoot!.querySelector<HTMLElement>("[data-link]")!.click();
    expect(detail).toEqual({ service: "Spotify" });
  });

  it("a timed-out service gets one quiet line", async () => {
    const el = await view([{ service: "Apple Music", items: [], error: "timeout" }]);
    expect(el.shadowRoot!.textContent).toContain("Apple Music didn't answer. Try again.");
  });
});

describe("SearchModel chips", () => {
  it("tells the view about a kind change at once, even with no query", () => {
    const { api } = deferredApi();
    let changes = 0;
    const m = new SearchModel(api, () => { changes++; });
    m.setKind("album");
    expect(changes).toBe(1);
    expect(m.kind).toBe("album");
  });

  it("notifies again when the request starts, not only when it lands", () => {
    vi.useFakeTimers();
    const { api } = deferredApi();
    let changes = 0;
    const m = new SearchModel(api, () => { changes++; });
    m.setQuery("dre"); vi.advanceTimersByTime(300);
    const before = changes;
    m.setKind("album");
    expect(changes).toBeGreaterThan(before + 0);
    expect(m.loading).toBe(true);
  });
});
