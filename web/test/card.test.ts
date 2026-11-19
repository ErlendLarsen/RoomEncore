import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError, HouseholdStore, type SocketStatus } from "@roomencore/client";
import { HaSocket, haFetch, type HassLike } from "../src/card/ha-transport";
import "../src/card/roomencore-panel";
import type { RoomEncorePanel } from "../src/card/roomencore-panel";
import type { AppRoot } from "../src/app-root";
import type { ServicesSheet } from "../src/views/services-sheet";
import { artSrc, setArtBuilder, webArtSrc } from "../src/art";
import { group, household } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A fake `hass`: callWS answers `roomencore/request` from `routes` (by "METHOD /path"), and subscribe hands out `push`. */
function fakeHass(opts: { admin?: boolean; routes?: Record<string, { status: number; body?: unknown }>;
  info?: () => Promise<unknown> } = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const subs: Array<Record<string, unknown>> = [];
  let listener: ((m: unknown) => void) | null = null;
  const unsub = vi.fn();
  const routes = { "GET /api/v1/state": { status: 200, body: household() }, "GET /api/v1/scenes": { status: 200, body: [] }, ...opts.routes };
  const hass: HassLike = {
    user: { is_admin: opts.admin ?? true },
    callWS: vi.fn(async (msg: Record<string, unknown>) => {
      sent.push(msg);
      if (msg.type === "roomencore/info") return opts.info ? opts.info() : { art_key: "k 1", entry_id: "e1" };
      const r = routes[`${String(msg.method)} ${String(msg.path)}` as keyof typeof routes];
      return r ?? { status: 404, body: { error: "not_found", detail: "no route" } };
    }) as HassLike["callWS"],
    connection: {
      subscribeMessage: vi.fn(async (cb: (m: unknown) => void, msg: Record<string, unknown>) => {
        subs.push(msg); listener = cb; return unsub;
      }) as HassLike["connection"]["subscribeMessage"],
    },
  };
  return { hass, sent, subs, unsub, push: (m: unknown) => listener?.(m) };
}

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); setArtBuilder(webArtSrc); });

describe("haFetch", () => {
  it("turns a client GET into one roomencore/request with the /api/v1 path and no token", async () => {
    const { hass, sent } = fakeHass();
    const api = new ApiClient("", "dummy", haFetch(hass, "e1"));
    const s = await api.getState();
    expect(s.groups.LR).toBeDefined();
    expect(sent).toEqual([{ type: "roomencore/request", entry_id: "e1", method: "GET", path: "/api/v1/state" }]);
  });

  it("sends a JSON body and leaves entry_id out when not configured", async () => {
    const { hass, sent } = fakeHass({ routes: { "POST /api/v1/groups/LR/seek": { status: 204 } } });
    await new ApiClient("", "dummy", haFetch(hass)).seek("LR", 30);
    expect(sent).toEqual([{ type: "roomencore/request", method: "POST", path: "/api/v1/groups/LR/seek", body: { position_s: 30 } }]);
  });

  it("surfaces a 404 {status, body} as ApiError with the code", async () => {
    const { hass } = fakeHass({ routes: { "GET /api/v1/state": { status: 404, body: { error: "not_found", detail: "gone" } } } });
    const err = await new ApiClient("", "dummy", haFetch(hass)).getState().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
    expect((err as ApiError).code).toBe("not_found");
  });

  it("keeps query strings", async () => {
    const { hass, sent } = fakeHass({ routes: { "GET /api/v1/music/search?q=a%20b&limit=20": { status: 200, body: [] } } });
    await new ApiClient("", "dummy", haFetch(hass)).search("a b");
    expect(sent[0]!.path).toBe("/api/v1/music/search?q=a%20b&limit=20");
  });
});

describe("HaSocket", () => {
  it("delivers subscribe messages to the store, and recovers after status closed", async () => {
    const f = fakeHass();
    const statuses: SocketStatus[] = [];
    const api = new ApiClient("", "dummy", haFetch(f.hass));
    const store = new HouseholdStore(api, (onMessage, onStatus) =>
      new HaSocket(f.hass, undefined, onMessage, (s) => { statuses.push(s); onStatus(s); }));
    await store.start();
    await tick();
    expect(f.subs).toEqual([{ type: "roomencore/subscribe" }]);

    f.push({ type: "state", state: household(group({ name: "Pushed" })) });
    expect(store.status).toBe("open");
    expect(store.state!.groups.LR!.name).toBe("Pushed");

    f.push({ type: "status", status: "closed" });
    expect(store.status).toBe("closed");
    f.push({ type: "state", state: household(group({ name: "Back" })) });
    expect(store.status).toBe("open");
    expect(store.state!.groups.LR!.name).toBe("Back");

    const events: string[] = [];
    store.subscribe((e) => events.push(e.type));
    f.push({ type: "scenes_changed" });
    expect(events).toContain("scenes_changed");

    store.stop();
    expect(f.unsub).toHaveBeenCalled();
    expect(statuses.at(-1)).toBe("closed");
  });

  it("uses the latest hass when it starts", async () => {
    const a = fakeHass(); const b = fakeHass();
    let current = a.hass;
    const sock = new HaSocket(() => current, "e1", () => {}, () => {});
    current = b.hass;
    sock.start();
    await tick();
    expect(a.subs).toEqual([]);
    expect(b.subs).toEqual([{ type: "roomencore/subscribe", entry_id: "e1" }]);
    sock.stop();
  });
});

async function card(config: Record<string, unknown>, f: ReturnType<typeof fakeHass>) {
  const el = document.createElement("roomencore-panel") as RoomEncorePanel;
  el.setConfig(config);
  document.body.append(el);
  el.hass = f.hass;
  for (let i = 0; i < 5; i++) await tick();
  const app = el.shadowRoot!.querySelector("re-app") as AppRoot;
  await app.updateComplete;
  return { el, app };
}

describe("<roomencore-panel> in the House dashboard", () => {
  it("runs the app in House mode, and showRoom picks that room's group", async () => {
    const f = fakeHass();
    const { el, app } = await card({ type: "custom:roomencore-panel" }, f);
    expect(app.house).toBe(true);
    const show = vi.spyOn(app, "showRoom");
    el.showRoom("Kitchen");
    expect(show).toHaveBeenCalledWith("Kitchen");
  });
});

describe("<roomencore-panel>", () => {
  it("works without entry_id, shows the shell and never pairing or a stored token", async () => {
    const f = fakeHass();
    const { el, app } = await card({}, f);
    expect(app.shadowRoot!.querySelector("re-pairing")).toBeNull();
    expect(app.shadowRoot!.querySelector("nav")).not.toBeNull();
    expect(f.sent.some((m) => m.type === "roomencore/request" && m.path === "/api/v1/state" && !("entry_id" in m))).toBe(true);
    expect(f.subs).toEqual([{ type: "roomencore/subscribe" }]);
    expect(localStorage.getItem("roomencore.token")).toBeNull();
    expect(el.getCardSize()).toBeGreaterThan(0);
  });

  it("passes entry_id through and connects once across repeated hass sets", async () => {
    const f = fakeHass();
    const { el } = await card({ type: "custom:roomencore-panel", entry_id: "e1" }, f);
    el.hass = { ...f.hass };
    el.hass = { ...f.hass };
    await tick();
    expect(f.subs).toEqual([{ type: "roomencore/subscribe", entry_id: "e1" }]);
    expect(f.sent.filter((m) => m.type === "roomencore/info")).toEqual([{ type: "roomencore/info", entry_id: "e1" }]);
  });

  it("rejects an invalid config", () => {
    const el = document.createElement("roomencore-panel") as RoomEncorePanel;
    expect(() => el.setConfig({ entry_id: 5 } as never)).toThrow();
  });

  it("routes http speaker art through HA with the art key", async () => {
    await card({}, fakeHass());
    expect(artSrc("http://10.0.0.5:1400/getaa?u=x"))
      .toBe("/api/roomencore/art?u=http%3A%2F%2F10.0.0.5%3A1400%2Fgetaa%3Fu%3Dx&key=k%201");
    expect(artSrc("https://cdn/a.jpg")).toBe("https://cdn/a.jpg");
  });

  it("waits for the art key before connecting, so art rendered from the first state uses it", async () => {
    let resolve!: (v: unknown) => void;
    const art = "http://10.0.0.5:1400/getaa?u=x";
    const f = fakeHass({ info: () => new Promise((r) => { resolve = r; }),
      routes: { "GET /api/v1/state": { status: 200, body: household(group({ track: { ...group().track!, art_url: art } })) } } });
    const el = document.createElement("roomencore-panel") as RoomEncorePanel;
    el.setConfig({});
    document.body.append(el);
    setArtBuilder(() => "web builder"); // stands in for the web app's builder: the card must replace it
    el.hass = f.hass;
    for (let i = 0; i < 5; i++) await tick();
    expect(artSrc(art)).toBe(art); // card mode without a key: unchanged, never the web app's /api/v1/art form
    expect(f.sent.map((m) => m.type)).toEqual(["roomencore/info"]);
    expect(f.subs).toEqual([]);

    resolve({ art_key: "late", entry_id: "e1" });
    for (let i = 0; i < 5; i++) await tick();
    const app = el.shadowRoot!.querySelector("re-app") as AppRoot;
    await app.updateComplete;
    const src = app.shadowRoot!.querySelector(".ambient img")!.getAttribute("src");
    expect(src).toBe(`/api/roomencore/art?u=${encodeURIComponent(art)}&key=late`);
  });

  it("connects without a key when info fails, leaving speaker art unchanged", async () => {
    const f = fakeHass({ info: () => Promise.reject(new Error("unknown command")) });
    const { app } = await card({}, f);
    expect(app.shadowRoot!.querySelector("nav")).not.toBeNull();
    expect(artSrc("http://10.0.0.5:1400/a")).toBe("http://10.0.0.5:1400/a");
  });

  it("after the server refuses, a later hass update tries again (not on every update)", async () => {
    let state: { status: number; body?: unknown } = { status: 401, body: { error: "unauthorized" } };
    const f = fakeHass();
    const call = f.hass.callWS as unknown as ReturnType<typeof vi.fn>;
    const inner = call.getMockImplementation() as (m: Record<string, unknown>) => Promise<unknown>;
    call.mockImplementation(async (m: Record<string, unknown>) => (m.path === "/api/v1/state" ? state : inner(m)));
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { el, app } = await card({}, f);
    expect(app.shadowRoot!.textContent).toContain("refused");

    state = { status: 200, body: household() };
    el.hass = { ...f.hass };
    for (let i = 0; i < 5; i++) await tick();
    expect(f.subs).toHaveLength(1);

    now.mockReturnValue(1_000_000 + 60_000);
    el.hass = { ...f.hass };
    for (let i = 0; i < 5; i++) await tick();
    await app.updateComplete;
    expect(f.subs).toHaveLength(2);
    expect(app.shadowRoot!.querySelector("nav")).not.toBeNull();
    now.mockRestore();
  });

  it("non-admins get canEdit=false and no Link in Music services", async () => {
    const services = [{ name: "Spotify", kind: "smapi", linked: false }];
    const f = fakeHass({ admin: false, routes: { "GET /api/v1/music/services": { status: 200, body: services } } });
    const { app } = await card({}, f);
    expect(app.canEdit).toBe(false);
    const sheet = app.shadowRoot!.querySelector("re-services") as ServicesSheet;
    expect(sheet.canEdit).toBe(false);
    sheet.open = true;
    await sheet.updateComplete; await tick(); await sheet.updateComplete;
    expect(sheet.shadowRoot!.textContent).toContain("Spotify");
    expect([...sheet.shadowRoot!.querySelectorAll("button")].map((b) => b.textContent!.trim())).not.toContain("Link");
  });

  it("admins keep Link", async () => {
    const services = [{ name: "Spotify", kind: "smapi", linked: false }];
    const f = fakeHass({ admin: true, routes: { "GET /api/v1/music/services": { status: 200, body: services } } });
    const { app } = await card({}, f);
    expect(app.canEdit).toBe(true);
    const sheet = app.shadowRoot!.querySelector("re-services") as ServicesSheet;
    sheet.open = true;
    await sheet.updateComplete; await tick(); await sheet.updateComplete;
    expect([...sheet.shadowRoot!.querySelectorAll("button")].map((b) => b.textContent!.trim())).toContain("Link");
  });
});
