import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/search-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const paths = (sent: Array<Record<string, unknown>>) => sent.map((m) => `${m.method} ${m.path}`);
const music = { ref: "fake:album:a1", kind: "album", title: "Rumours", subtitle: "Fleetwood Mac", playable: true, browsable: true, editable: false, provider: "fake" };

async function mount(routes: Record<string, { status: number; body: unknown }> = {}) {
  const f = fakeHass({ routes: {
    ...routes,
    "GET /api/v1/state": { status: 200, body: multiHousehold() },
    "GET /api/v1/search?q=rum&limit=20": { status: 200, body: { groups: [{ provider: "fake", name: "Fake Music", status: "ok", sections: { album: [music] }, next: {} }] } },
  } });
  const el = document.createElement("roomencore-search") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig({ speaker: "Kitchen" });
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}
const q = (el: HTMLElement, sel: string) => el.shadowRoot!.querySelector(sel) as (HTMLElement & Record<string, any>) | null;
const open = (el: HTMLElement, detail: unknown) => {
  q(el, "re-search")!.dispatchEvent(new CustomEvent("open", { detail, bubbles: true, composed: true }));
  return settle();
};

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-search artists", () => {
  const artist = { ...music, ref: "fake:artist:ar1", kind: "artist", title: "Fake Artist", playable: false };
  const providers = (capabilities: string[]) => ({ status: 200, body: [{ id: "fake", name: "Fake Music", status: "connected", capabilities, library_kinds: [] }] });
  const back = async (el: HTMLElement, sel: string) => {
    q(el, sel)!.dispatchEvent(new CustomEvent("back", { bubbles: true, composed: true }));
    await settle();
  };

  it("opens an artist page, a release from it, and goes back one step at a time", async () => {
    const { el, f } = await mount({
      "GET /api/v1/music/providers": providers(["search", "links"]),
      "GET /api/v1/music/artists/fake%3Aartist%3Aar1": { status: 200, body: { artist, top: [], sections: [] } },
    });
    await open(el, artist);
    expect(paths(f.sent)).toContain("GET /api/v1/music/artists/fake%3Aartist%3Aar1");
    const page = q(el, "re-artist")!;
    page.dispatchEvent(new CustomEvent("open", { detail: music, bubbles: true, composed: true }));
    await settle();
    expect(q(el, "re-music-detail")).not.toBeNull();
    await back(el, "re-music-detail");
    expect(q(el, "re-music-detail")).toBeNull();
    expect(q(el, "re-artist")).toBe(page);
    await back(el, "re-artist");
    expect(q(el, "re-artist")).toBeNull();
    expect(q(el, "re-search")).not.toBeNull();
  });

  it("says so when the artist page needs a relink", async () => {
    const { el } = await mount({
      "GET /api/v1/music/providers": providers(["search", "links"]),
      "GET /api/v1/music/artists/fake%3Aartist%3Aar1": { status: 409, body: { error: "provider_not_connected" } },
    });
    await open(el, artist);
    expect(q(el, "re-toast")!.message).toBe("Open RoomEncore to do that");
  });

  it("keeps the old detail page when the service has no artist page", async () => {
    const { el } = await mount({ "GET /api/v1/music/providers": providers(["search"]) });
    await open(el, artist);
    expect(q(el, "re-artist")).toBeNull();
    expect(q(el, "re-music-detail")).not.toBeNull();
  });
});

describe("roomencore-search", () => {
  it("typing searches", async () => {
    const { f, el } = await mount();
    const input = q(el, "re-search")!.shadowRoot!.querySelector("input")!;
    input.value = "rum";
    input.dispatchEvent(new Event("input"));
    await tick(400);
    expect(paths(f.sent)).toContain("GET /api/v1/search?q=rum&limit=20");
  });

  it("open music item shows detail in place, back returns with the query kept", async () => {
    const { el } = await mount();
    const input = q(el, "re-search")!.shadowRoot!.querySelector("input")!;
    input.value = "rum";
    input.dispatchEvent(new Event("input"));
    await tick(400);
    await open(el, music);
    expect(q(el, "re-music-detail")).not.toBeNull();
    expect(q(el, "re-search")).toBeNull();
    q(el, "re-music-detail")!.dispatchEvent(new CustomEvent("back", { bubbles: true, composed: true }));
    await settle();
    expect(q(el, "re-music-detail")).toBeNull();
    expect(q(el, "re-search")!.shadowRoot!.querySelector("input")!.value).toBe("rum");
  });

  it("scrolls inside a 420px box by default, or the configured height, also for a detail", async () => {
    const { el } = await mount();
    const box = () => q(el, ".scroll")!;
    expect(box().style.height).toBe("420px");
    expect(box().querySelector("re-search")).not.toBeNull();
    el.setConfig({ speaker: "Kitchen", height: 300 });
    await settle();
    expect(box().style.height).toBe("300px");
    await open(el, music);
    expect(box().style.height).toBe("300px");
    expect(box().querySelector("re-music-detail")).not.toBeNull();    el.setConfig({ speaker: "Kitchen", height: "tall" });
    await settle();
    expect(box().style.height).toBe("420px");  });

  it("detail play uses the resolved group", async () => {
    const { el } = await mount();
    await open(el, music);
    expect(q(el, "re-music-detail")!.group.id).toBe("g2");
  });

  it("opens an album listed inside an opened page", async () => {
    const { el } = await mount();
    await open(el, music);
    q(el, "re-music-detail")!.dispatchEvent(new CustomEvent("open", { detail: { ...music, ref: "fake:album:a2" }, bubbles: true, composed: true }));
    await settle();
    expect(el.shadowRoot!.querySelectorAll("re-music-detail")).toHaveLength(2);
  });

  it("opening something that isn't a music item toasts", async () => {
    const { el } = await mount();
    await open(el, { kind: "playlist", service: "Sonos", title: "P" });
    expect(q(el, "re-music-detail")).toBeNull();
    expect(el.shadowRoot!.querySelector("re-toast")!.shadowRoot!.textContent).toContain("Open RoomEncore to do that");
  });

  it("getCardSize is 6", async () => {
    const { el } = await mount();
    expect(el.getCardSize()).toBe(6);
  });
});
