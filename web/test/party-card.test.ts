import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/party-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const paths = (sent: Array<Record<string, unknown>>) => sent.map((m) => `${m.method} ${m.path}`);
const req = (id: number, title: string, status: string, guest_id = 1) =>
  ({ id, guest_id, ref: `r${id}`, title, artist: "Band", art: null, uri: `u${id}`, status, created_at: id });
const ACTIVE = {
  active: true, group_id: "g2", service: "spotify", code: "abc", approval: true, max_waiting: 3, max_total: null,
  started_at: 1, join_path: "/join/abc", join_url: "http://re.local:8584/join/abc",
  guests: [{ id: 1, name: "Ann", blocked: false, joined_at: 1 }],
  requests: [req(9, "Queued one", "queued"), req(8, "Second", "pending"), req(7, "First", "pending")],
};
const PROVIDERS = [
  { id: "s303", name: "Cloud Tunes", status: "connected", capabilities: ["search"], library_kinds: ["browse"], service_id: 303 },
  { id: "apple", name: "Apple Music", status: "not_connected", capabilities: ["search"], library_kinds: [] },
  { id: "radio", name: "Radio", status: "connected", capabilities: ["browse"], library_kinds: [] },
  { id: "spotify", name: "Spotify", status: "connected", capabilities: ["search"], library_kinds: [] },
];

async function mount(party: unknown, cfg: Record<string, unknown> = {}, extra: Record<string, { status: number; body?: unknown }> = {}) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: multiHousehold() },
    "GET /api/v1/party": { status: 200, body: party },
    "GET /api/v1/music/providers": { status: 200, body: PROVIDERS },
    "PUT /api/v1/party": { status: 200, body: ACTIVE },
    "POST /api/v1/party/requests/7/approve": { status: 200, body: { ...req(7, "First", "queued") } },
    "POST /api/v1/party/requests/8/reject": { status: 204 },
    ...extra,
  } });
  const el = document.createElement("roomencore-party") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}
const root = (el: HTMLElement) => el.shadowRoot!;
const btn = (el: HTMLElement, sel: string) => root(el).querySelector(sel) as HTMLButtonElement;

afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); vi.restoreAllMocks(); });

describe("roomencore-party", () => {
  it("shows the QR, link, speaker and pending requests oldest first", async () => {
    const { f, el } = await mount(ACTIVE, { title: "Tonight" });
    expect(paths(f.sent)).toContain("GET /api/v1/party");
    const qr = root(el).querySelector(".qr")!;
    expect(qr.querySelector("svg")).not.toBeNull();
    expect(root(el).querySelector(".link")!.textContent).toContain("http://re.local:8584/join/abc");
    expect(root(el).querySelector(".speaker")!.textContent).toContain("B kitchen");
    expect(root(el).querySelector("h2")!.textContent).toContain("Tonight");
    const titles = [...root(el).querySelectorAll(".pending li .t")].map((n) => n.textContent);
    expect(titles).toEqual(["First", "Second"]);
  });

  it("approve and reject call the server and reload", async () => {
    const { f, el } = await mount(ACTIVE);
    btn(el, ".pending li .approve").click();
    await settle();
    root(el).querySelectorAll<HTMLButtonElement>(".pending li .reject")[1]!.click();
    await settle();
    const p = paths(f.sent);
    expect(p).toContain("POST /api/v1/party/requests/7/approve");
    expect(p).toContain("POST /api/v1/party/requests/8/reject");
    expect(p.filter((x) => x === "GET /api/v1/party").length).toBeGreaterThanOrEqual(3);
  });

  it("with no party shows a note and starts one in the first speaker with the first search provider", async () => {
    const { f, el } = await mount({ active: false });
    expect(root(el).querySelector(".note")!.textContent).toContain("No party");
    f.routes["GET /api/v1/party"] = { status: 200, body: ACTIVE };
    btn(el, ".start").click();
    await settle();
    const put = f.sent.find((m) => m.method === "PUT" && m.path === "/api/v1/party");
    expect(put?.body).toEqual({ group_id: "g2", service: "spotify" });
    expect(root(el).querySelector(".qr")).not.toBeNull();
  });

  it("starts the party in the picked group", async () => {
    const { f, el } = await mount({ active: false });
    root(el).querySelector("re-speaker-switcher")!.dispatchEvent(new CustomEvent("select", { detail: "g3" }));
    await settle();
    btn(el, ".start").click();
    await settle();
    const put = f.sent.find((m) => m.method === "PUT" && m.path === "/api/v1/party");
    expect(put?.body).toEqual({ group_id: "g3", service: "spotify" });
  });

  it("shows the server's error when starting fails", async () => {
    const { el } = await mount({ active: false }, {}, {
      "PUT /api/v1/party": { status: 400, body: { error: "invalid_request", detail: "spotify cannot search" } } });
    btn(el, ".start").click();
    await settle();
    expect(root(el).querySelector(".error")!.textContent).toContain("spotify cannot search");
  });

  it("explains a refusal for a non-admin user", async () => {
    const { f, el } = await mount({ active: false });
    const real = f.hass.callWS;
    f.hass.callWS = vi.fn(async (msg: Record<string, unknown>) => {
      if (msg.method === "PUT") throw { code: "forbidden", message: "PUT /api/v1/party is not allowed" };
      return real(msg);
    }) as typeof real;
    btn(el, ".start").click();
    await settle();
    expect(root(el).querySelector(".error")!.textContent).toContain("admin");
  });

  it("hides Start party from a non-admin user", async () => {
    const { f, el } = await mount({ active: false });
    f.hass.user = { is_admin: false };
    el.hass = f.hass;
    await settle();
    expect(root(el).querySelector(".start")).toBeNull();
    expect(root(el).querySelector(".note")!.textContent).toContain("admin");
  });

  it("clears a failed load's error once the party loads again", async () => {
    const { f, el } = await mount({ active: false }, {}, {
      "GET /api/v1/party": { status: 503, body: { error: "unavailable", detail: "server busy" } } });
    expect(root(el).querySelector(".error")!.textContent).toContain("server busy");
    f.routes["GET /api/v1/party"] = { status: 200, body: ACTIVE };
    f.push({ type: "party_changed" });
    await settle();
    expect(root(el).querySelector(".qr")).not.toBeNull();
    expect(root(el).querySelector(".error")).toBeNull();
  });

  it("says so when no service can search", async () => {
    const { f, el } = await mount({ active: false }, {}, {
      "GET /api/v1/music/providers": { status: 200, body: PROVIDERS.slice(0, 2) } });
    btn(el, ".start").click();
    await settle();
    expect(root(el).querySelector(".error")!.textContent).toContain("search");
    expect(f.sent.some((m) => m.method === "PUT")).toBe(false);
  });

  it("reloads on party_changed", async () => {
    const { f, el } = await mount({ active: false });
    f.routes["GET /api/v1/party"] = { status: 200, body: ACTIVE };
    f.push({ type: "party_changed" });
    await settle();
    expect(root(el).querySelector(".qr")).not.toBeNull();
  });

  it("polls every 5 seconds while connected and stops when removed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { f, el } = await mount({ active: false });
    f.push({ type: "status", status: "open" });
    await settle();
    const count = () => paths(f.sent).filter((x) => x === "GET /api/v1/party").length;
    const before = count();
    vi.advanceTimersByTime(5000);
    await settle();
    expect(count()).toBe(before + 1);
    el.remove();
    vi.advanceTimersByTime(10000);
    await settle();
    expect(count()).toBe(before + 1);
  });

  it("needs no config, rejects a non-string title, and has a stub config", async () => {
    const el = document.createElement("roomencore-party") as RoomEncoreCardBase;
    expect(() => el.setConfig({})).not.toThrow();
    expect(() => el.setConfig({ title: 3 } as never)).toThrow();
    const ctor = customElements.get("roomencore-party") as unknown as { getStubConfig(h: unknown): unknown };
    expect(ctor.getStubConfig({})).toEqual({});
    const cards = (window as unknown as { customCards: Array<{ type: string }> }).customCards;
    expect(cards.some((c) => c.type === "roomencore-party")).toBe(true);
  });

  it("passes show_selector: false on to the card", async () => {
    const { el } = await mount(null, { show_selector: false });
    expect(el.shadowRoot!.querySelector(".pick-speaker")).toBeNull();
  });
});
