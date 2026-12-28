import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/roomencore-panel";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const item = (id: string, title: string) => ({ id, title, subtitle: null, art_url: null, kind: "playlist", service: "sonos", uri: `x:${id}`, metadata: null, queueable: true });
const lists = [item("SQ:3", "Morning"), item("SQ:7", "Road trip")];

async function mount(config: Record<string, unknown>) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: multiHousehold() },
    "GET /api/v1/library/playlists": { status: 200, body: { items: lists } },
    "GET /api/v1/library/playlists/SQ%3A7/items?offset=0&limit=100": { status: 200, body: { items: [], total: 0 } },
    "GET /api/v1/library/playlists/SQ%3A3/items?offset=0&limit=100": { status: 200, body: { items: [], total: 0 } },
  } });
  const el = document.createElement("roomencore-playlist") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig({ speaker: "Kitchen", ...config });
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}
const q = (el: HTMLElement, sel: string) => el.shadowRoot!.querySelector(sel) as (HTMLElement & Record<string, any>) | null;

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-playlist", () => {
  it("playlist by title", async () => {
    const { el } = await mount({ playlist: "road TRIP" });
    const v = q(el, "re-playlist")!;
    expect(v.item.title).toBe("Road trip");
    expect(v.group.id).toBe("g2");
  });

  it("playlist by id", async () => {
    const { el } = await mount({ playlist: "SQ:7" });
    expect(q(el, "re-playlist")!.item.id).toBe("SQ:7");
  });

  it("picker without playlist", async () => {
    const { el } = await mount({});
    const buttons = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.pick")];
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(["Morning", "Road trip"]);
    buttons[1]!.click();
    await settle();
    expect(q(el, "re-playlist")!.item.id).toBe("SQ:7");
    expect(q(el, "re-playlist")!.noBack).toBe(false);
    q(el, "re-playlist")!.dispatchEvent(new CustomEvent("back"));
    await settle();
    expect(q(el, "re-playlist")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("button.pick").length).toBe(2);
  });

  it("configured playlist has no back target", async () => {
    const { el } = await mount({ playlist: "Morning" });
    expect(q(el, "re-playlist")!.noBack).toBe(true);
    q(el, "re-playlist")!.dispatchEvent(new CustomEvent("back"));
    await settle();
    expect(q(el, "re-playlist")!.item.id).toBe("SQ:3");
  });

  it("unknown playlist notice", async () => {
    const { el } = await mount({ playlist: "Nope" });
    expect(el.shadowRoot!.textContent).toContain("Playlist not found: Nope");
  });

  it("a failed load shows an error row and Try again reloads", async () => {
    const { f, el } = await mount({});
    f.routes["GET /api/v1/library/playlists"] = { status: 500, body: { error: "boom" } };
    el.remove();
    document.body.append(el);
    el.hass = f.hass;
    await settle();
    expect(el.shadowRoot!.textContent).toContain("Couldn't load playlists");
    expect(el.shadowRoot!.textContent).not.toContain("No playlists");
    f.routes["GET /api/v1/library/playlists"] = { status: 200, body: { items: lists } };
    expect(q(el, "button.retry")!.textContent).toBe("Try again");
    q(el, "button.retry")!.click();
    await settle();
    expect(el.shadowRoot!.querySelectorAll("button.pick").length).toBe(2);
  });

  it("getCardSize is 5", async () => {
    const { el } = await mount({});
    expect(el.getCardSize()).toBe(5);
  });

  it("bundle registers all cards", () => {
    for (const t of ["roomencore-now-playing", "roomencore-queue", "roomencore-search", "roomencore-playlist"]) {
      expect(customElements.get(t)).toBeDefined();
    }
    const types = (window as any).customCards.map((c: any) => c.type);
    expect(types).toEqual(expect.arrayContaining(["roomencore-now-playing", "roomencore-queue", "roomencore-search", "roomencore-playlist", "roomencore-panel"]));
  });
});

describe("re-playlist noBack", () => {
  it("hides the back button only when set", async () => {
    const el = document.createElement("re-playlist") as any;
    el.item = item("p", "Mix");
    el.api = { playlistItems: async () => ({ items: [], total: 0 }) };
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot.querySelector("button.back")).not.toBeNull();
    el.noBack = true;
    await el.updateComplete;
    expect(el.shadowRoot.querySelector("button.back")).toBeNull();
  });
});
