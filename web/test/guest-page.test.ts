import { afterEach, describe, expect, it } from "vitest";
import type { GuestParty } from "@roomencore/client";
import "../src/party/guest-page";
import type { GuestPage } from "../src/party/guest-page";
import { GUEST_KEY } from "../src/party/guest-model";

type Reply = { status: number; body?: unknown };
interface Call { method: string; url: string; auth: string | null; body: unknown }

/** A fake server: routes match `METHOD /path` (query ignored); each route answers until replaced. */
function fakeServer(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push({ method, url: u.pathname + u.search, auth: new Headers(init.headers).get("authorization"),
                 body: init.body ? JSON.parse(String(init.body)) : undefined });
    const r = routes[`${method} ${u.pathname}`] ?? { status: 404, body: { error: "not_found" } };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
  return { fn, calls, routes };
}

const status = (p: Partial<GuestParty> = {}): GuestParty => ({
  speaker: "Kitchen", service: "spotify", approval: true, limits: { max_waiting: 3, max_total: null },
  now_playing: { title: "Song A", artist: "Band", art: null }, mine: [], waiting: 0, total: 0, ...p });

const tick = async (ms = 0) => { await new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 5; i++) await Promise.resolve(); };

async function mount(server: ReturnType<typeof fakeServer>, hash = "#c=code1") {
  history.replaceState(null, "", `/party${hash}`);
  const el = document.createElement("re-guest-party") as GuestPage;
  el.baseUrl = "http://h";
  el.fetchFn = server.fn;
  el.debounceMs = 0;
  el.pollMs = 60_000;
  document.body.append(el);
  await tick(); await el.updateComplete;
  return el;
}
const $ = (el: Element, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement | null;
const $$ = (el: Element, s: string) => [...el.shadowRoot!.querySelectorAll(s)] as HTMLElement[];
const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
const settle = async (el: GuestPage, ms = 0) => { await tick(ms); await el.updateComplete; await tick(); await el.updateComplete; };

async function join(el: GuestPage, name = "Ada") {
  ($(el, "input[name=name]") as HTMLInputElement).value = name;
  $(el, "form.join")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await settle(el);
}
async function find(el: GuestPage, q: string) {
  const box = $(el, "input[type=search]") as HTMLInputElement;
  box.value = q;
  box.dispatchEvent(new Event("input"));
  await settle(el, 5);
}

afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe("guest page", () => {
  it("strips the code from the address and asks for a name", async () => {
    const el = await mount(fakeServer({}));
    expect(location.hash).toBe("");
    expect(location.pathname).toBe("/party");
    expect(($(el, "input[name=name]") as HTMLInputElement).maxLength).toBe(30);
  });

  it("joins, saves the token for this code and shows the party", async () => {
    const s = fakeServer({
      "POST /api/v1/party/join": { status: 200, body: { token: "gt", guest: { id: 1, name: "Ada" } } },
      "GET /api/v1/guest/party": { status: 200, body: status({ waiting: 1 }) },
    });
    const el = await mount(s);
    await join(el);
    expect(s.calls[0]).toMatchObject({ method: "POST", url: "/api/v1/party/join", auth: null, body: { code: "code1", name: "Ada" } });
    expect(JSON.parse(localStorage.getItem(GUEST_KEY)!)).toEqual({ code: "code1", token: "gt" });
    expect(s.calls[1]).toMatchObject({ url: "/api/v1/guest/party", auth: "Bearer gt" });
    expect(text(el)).toContain("Kitchen");
    expect(text(el)).toContain("Song A");
    expect(text(el)).toContain("1 of 3 waiting");
  });

  it("shows the ended copy when the code is wrong", async () => {
    const el = await mount(fakeServer({ "POST /api/v1/party/join": { status: 404, body: { error: "not_found" } } }));
    await join(el);
    expect(text(el)).toContain("This party has ended");
  });

  it("reuses a saved token for the same code without asking again", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "saved" }));
    const s = fakeServer({ "GET /api/v1/guest/party": { status: 200, body: status() } });
    const el = await mount(s);
    expect($(el, "input[name=name]")).toBeNull();
    expect(s.calls[0]!.auth).toBe("Bearer saved");
  });

  it("asks for a name again when the saved token is for another party", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "old", token: "saved" }));
    const s = fakeServer({});
    const el = await mount(s);
    expect($(el, "input[name=name]")).not.toBeNull();
    expect(s.calls).toHaveLength(0);
  });

  it("drops the token on 401 and says the party ended", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "saved" }));
    const el = await mount(fakeServer({ "GET /api/v1/guest/party": { status: 401, body: { error: "unauthorized" } } }));
    expect(localStorage.getItem(GUEST_KEY)).toBeNull();
    expect(text(el)).toContain("This party has ended");
  });

  it("explains how to join when opened without a code", async () => {
    const el = await mount(fakeServer({}), "");
    expect(text(el)).toContain("Scan the QR code");
  });

  it("switches to a newly scanned code while the page is open", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "gt" }));
    const s = fakeServer({ "GET /api/v1/guest/party": { status: 200, body: status() } });
    const el = await mount(s);
    expect(text(el)).toContain("Song A");
    history.replaceState(null, "", "/party#c=code2");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await settle(el);
    expect($(el, "input[name=name]")).not.toBeNull();
    expect(text(el)).not.toContain("Song A");
    expect(location.hash).toBe("");
    s.routes["POST /api/v1/party/join"] = { status: 200, body: { token: "gt2", guest: { id: 2, name: "Ada" } } };
    await join(el);
    expect(s.calls.find((c) => c.method === "POST")!.body).toMatchObject({ code: "code2" });
    expect(JSON.parse(localStorage.getItem(GUEST_KEY)!)).toMatchObject({ code: "code2", token: "gt2" });
  });

  it("searches, adds a song and lists it with its status", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "gt" }));
    const s = fakeServer({
      "GET /api/v1/guest/party": { status: 200, body: status() },
      "GET /api/v1/guest/search": { status: 200, body: { items: [{ ref: "spotify:track:1", title: "Hit", artist: "X", album: null, art: null }] } },
      "POST /api/v1/guest/requests": { status: 201, body: { id: 7, status: "pending" } },
    });
    const el = await mount(s);
    await find(el, "hit");
    expect(s.calls.some((c) => c.url === "/api/v1/guest/search?q=hit&limit=20")).toBe(true);
    expect(text(el)).toContain("Hit");
    s.routes["GET /api/v1/guest/party"] = { status: 200, body: status({ waiting: 1, total: 1, mine: [
      { id: 7, guest_id: 1, ref: "spotify:track:1", title: "Hit", artist: "X", art: null, uri: "u", status: "pending",
        created_at: 1790000000 }] }) };
    $$(el, "button.add")[0]!.click();
    await settle(el);
    expect(s.calls.find((c) => c.method === "POST")!.body).toEqual({ ref: "spotify:track:1" });
    expect(text(el)).toContain("Your songs");
    expect(text(el)).toContain("Waiting for approval");
    expect(text(el)).toContain("1 of 3 waiting");
  });

  it("loads the next page of results when the end of the list comes into view", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "gt" }));
    const item = (n: number) => ({ ref: `spotify:track:${n}`, title: `Hit ${n}`, artist: null, album: null, art: null });
    const s = fakeServer({
      "GET /api/v1/guest/party": { status: 200, body: status() },
      "GET /api/v1/guest/search": { status: 200, body: { items: [item(1)], next: "20" } },
    });
    const el = await mount(s);
    await find(el, "hit");
    s.routes["GET /api/v1/guest/search"] = { status: 200, body: { items: [item(2)], next: null } };
    el.shadowRoot!.querySelector("re-more")!.dispatchEvent(new CustomEvent("more", { bubbles: true, composed: true }));
    await settle(el);
    expect(s.calls.some((c) => c.url === "/api/v1/guest/search?q=hit&limit=20&cursor=20")).toBe(true);
    expect(text(el)).toContain("Hit 1");
    expect(text(el)).toContain("Hit 2");
    expect(el.shadowRoot!.querySelector("re-more")).toBeNull();
  });

  it("shows the limit copy when a request is refused", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "gt" }));
    const el = await mount(fakeServer({
      "GET /api/v1/guest/party": { status: 200, body: status({ waiting: 3 }) },
      "GET /api/v1/guest/search": { status: 200, body: { items: [{ ref: "r", title: "Hit", artist: null, album: null, art: null }] } },
      "POST /api/v1/guest/requests": { status: 422, body: { error: "limit_waiting" } },
    }));
    await find(el, "hit");
    $$(el, "button.add")[0]!.click();
    await settle(el);
    expect($(el, "[role=alert]")!.textContent).toContain("You have 3 songs waiting");
  });

  it("polls the party while visible and stops when taken off the page", async () => {
    localStorage.setItem(GUEST_KEY, JSON.stringify({ code: "code1", token: "gt" }));
    const s = fakeServer({ "GET /api/v1/guest/party": { status: 200, body: status() } });
    const el = await mount(s);
    el.pollMs = 10;
    el.restartPoll();
    await tick(45);
    const n = s.calls.length;
    expect(n).toBeGreaterThanOrEqual(3);
    document.body.replaceChildren();
    await tick(30);
    expect(s.calls.length).toBe(n);
  });
});
