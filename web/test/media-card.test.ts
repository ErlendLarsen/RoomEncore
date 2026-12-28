import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/roomencore-panel";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const calls = (sent: Array<Record<string, unknown>>) => sent.filter((m) => m.type === "roomencore/request");
const fav = { title: "Jazz FM", subtitle: "Station", art_url: "http://10.0.0.5:1400/a.jpg?x=1&y=2", kind: "favorite", queueable: false, uri: "x-sonosapi:s1", metadata: "<d/>" };
const rec = { title: "Rumours", subtitle: "Fleetwood Mac", art_url: null, kind: "album", queueable: true, ref: "fake:album:a1" };
const sections = [{ id: "favorites", title: "Favourites", items: [fav] }, { id: "recent", title: "Recently played", items: [rec] }];
const MEDIA = "GET /api/v1/media?sections=favorites%2Crecent&limit=12&speaker_id=r2";

async function mount(config: Record<string, unknown>, media: unknown = { status: 200, body: { sections } }) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: multiHousehold() },
    [MEDIA]: media as never,
    "GET /api/v1/media?sections=favorites&limit=12&speaker_id=r2": { status: 200, body: { sections: [sections[0]] } },
    "POST /api/v1/groups/g2/queue": { status: 202, body: { accepted: true } },
    "POST /api/v1/groups/g2/queue/items": { status: 202, body: { accepted: true } },
  } });
  const el = document.createElement("roomencore-media") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig({ speaker: "Kitchen", sections: ["favorites", "recent"], ...config });
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}
const root = (el: HTMLElement) => el.shadowRoot!;
const tiles = (el: HTMLElement) => [...root(el).querySelectorAll<HTMLButtonElement>("button.tile")];

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-media", () => {
  it("is registered in the picker", () => {
    expect(customElements.get("roomencore-media")).toBeDefined();
    expect((window as any).customCards.map((c: any) => c.type)).toContain("roomencore-media");
  });

  it("asks for the sections, limit and speaker, once", async () => {
    const { f } = await mount({});
    const reqs = calls(f.sent).filter((m) => String(m.path).startsWith("/api/v1/media"));
    expect(reqs.map((m) => m.path)).toEqual(["/api/v1/media?sections=favorites%2Crecent&limit=12&speaker_id=r2"]);
    await tick(50);
    expect(calls(f.sent).filter((m) => String(m.path).startsWith("/api/v1/media")).length).toBe(1);
  });

  it("loads again after the link to the server drops and comes back", async () => {
    const { f, el } = await mount({});
    const loads = () => calls(f.sent).filter((m) => String(m.path).startsWith("/api/v1/media")).length;
    f.push({ type: "state", state: multiHousehold() });
    await settle();
    expect(loads()).toBe(1); // the first connect is not a reconnect
    f.push({ type: "status", status: "closed" });
    await settle();
    expect(loads()).toBe(1);
    f.push({ type: "status", status: "open" });
    f.push({ type: "state", state: multiHousehold() });
    await settle();
    expect(loads()).toBe(2);
    expect(tiles(el).length).toBe(2);
  });

  it("defaults to favorites and drops unknown sections", async () => {
    const { f } = await mount({ sections: ["nope", "favorites", "bogus"] });
    expect(calls(f.sent).map((m) => m.path)).toContain("/api/v1/media?sections=favorites&limit=12&speaker_id=r2");
    document.body.innerHTML = "";
    const g = await mount({ sections: ["nope"] });
    expect(calls(g.f.sent).map((m) => m.path)).toContain("/api/v1/media?sections=favorites&limit=12&speaker_id=r2");
  });

  it("clamps columns to 2..8", async () => {
    const cols = (el: HTMLElement) => root(el).querySelector<HTMLElement>(".wrap")!.style.getPropertyValue("--cols");
    expect(cols((await mount({ columns: 1 })).el)).toBe("2");
    document.body.innerHTML = "";
    expect(cols((await mount({ columns: 9 })).el)).toBe("8");
    document.body.innerHTML = "";
    expect(cols((await mount({})).el)).toBe("4");
  });

  it("shows section titles and tiles; a single untitled section titles the card", async () => {
    const { el } = await mount({});
    expect([...root(el).querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Favourites", "Recently played"]);
    expect(tiles(el).length).toBe(2);
    document.body.innerHTML = "";
    const one = await mount({ sections: ["favorites"] });
    expect([...root(one.el).querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Favourites"]);
    document.body.innerHTML = "";
    const titled = await mount({ sections: ["favorites"], title: "Mine" });
    expect([...root(titled.el).querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Mine"]);
  });

  it("tap with a ref plays it now by ref", async () => {
    const { f, el } = await mount({});
    tiles(el)[1]!.click();
    await settle();
    const post = calls(f.sent).find((m) => m.path === "/api/v1/groups/g2/queue/items")!;
    expect(post.body).toEqual({ ref: "fake:album:a1", mode: "play_now" });
  });

  it("tap without a ref posts the uri and metadata to the queue", async () => {
    const { f, el } = await mount({});
    tiles(el)[0]!.click();
    await settle();
    const post = calls(f.sent).find((m) => m.path === "/api/v1/groups/g2/queue")!;
    expect(post.body).toEqual({ uri: "x-sonosapi:s1", mode: "play_now", metadata: "<d/>" });
  });

  it("empty section says nothing here yet; an unavailable section and a failed load say couldn't load", async () => {
    const { el } = await mount({}, { status: 200, body: { sections: [{ id: "favorites", title: "Favourites", items: [] }, { id: "recent", title: "Recently played", items: [], error: "unavailable" }] } });
    const text = root(el).textContent!;
    expect(text).toContain("Nothing here yet");
    expect(text).toContain("Couldn't load");
    document.body.innerHTML = "";
    const old = await mount({}, { status: 404, body: { error: "not_found" } });
    expect(root(old.el).textContent).toContain("Couldn't load");
    expect(root(old.el).querySelectorAll("button.tile").length).toBe(0);
  });

  it("a failed load offers Try again, which asks again", async () => {
    const { f, el } = await mount({}, { status: 500, body: { error: "boom" } });
    f.routes[MEDIA] = { status: 200, body: { sections } };
    root(el).querySelector<HTMLButtonElement>("button.retry")!.click();
    await settle();
    expect(tiles(el).length).toBe(2);
  });

  it("a missing cover shows the kind icon, a present one goes through the art builder", async () => {
    const { el } = await mount({});
    const [a, b] = tiles(el);
    expect(a!.querySelector("img")!.getAttribute("src")).toBe("/api/roomencore/art?u=http%3A%2F%2F10.0.0.5%3A1400%2Fa.jpg%3Fx%3D1%26y%3D2&key=k%201");
    expect(b!.querySelector("img")).toBeNull();
    expect(b!.querySelector("svg")).not.toBeNull();
  });

  it("clips the title to two lines and the subtitle to one", async () => {
    const { el } = await mount({});
    const css = root(el).querySelector("style:not(:first-child)")?.textContent ?? [...root(el).querySelectorAll("style")].map((x) => x.textContent).join("");
    const rule = (sel: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1]!.trim() === sel).map((m) => m[2]).join(" ");
    expect(rule(".tile b")).toContain("-webkit-line-clamp: 2");
    expect(rule(".tile b")).not.toContain("nowrap");
    expect(rule(".tile span")).toContain("nowrap");
  });
});
