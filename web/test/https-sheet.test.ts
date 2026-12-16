import { afterEach, describe, expect, it, vi } from "vitest";
import type { HttpsStatus } from "@roomencore/client";
import "../src/views/https-sheet";
import type { HttpsSheet } from "../src/views/https-sheet";
import { summary, warnings } from "../src/https-status";

const NOW = Date.parse("2026-12-16T00:00:00Z");
const day = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const ADDR = "https://roomencore.example.com:8584";
const status = (p: Partial<HttpsStatus> = {}): HttpsStatus => ({
  state: "on", problem: null, names: ["roomencore.example.com"], expires: day(80), address: ADDR, public_url_covered: null, port_mismatch: false,
  dns: { name: "roomencore.example.com", addresses: ["192.168.1.5"], points_here: true }, ...p,
});
const off = status({ state: "off", names: [], expires: null, address: null, dns: null });
const dns = (addresses: string[], points_here: boolean | null) => ({ name: "roomencore.example.com", addresses, points_here });
const keys = (s: HttpsStatus) => warnings(s, NOW).map((w) => w.key);
const text = (s: HttpsStatus) => warnings(s, NOW).map((w) => w.text).join(" ");

describe("warnings", () => {
  it("is empty for a healthy, off or external setup", () => {
    expect(keys(status())).toEqual([]);
    expect(keys(off)).toEqual([]);
    expect(keys({ ...off, state: "external", address: ADDR })).toEqual([]);
  });

  it.each([
    ["problem", status({ state: "error", problem: "key_mismatch" })],
    ["expired", status({ expires: day(-1) })],
    ["expires_soon", status({ expires: day(20) })],
    ["not_covered", status({ public_url_covered: false })],
    ["wrong_port", status({ port_mismatch: true })],
    ["no_address", status({ names: ["*.example.com"], address: null, dns: null })],
    ["no_resolve", status({ dns: dns([], false) })],
    ["elsewhere", status({ dns: dns(["192.168.1.9"], false) })],
  ])("%s", (key, s) => { expect(keys(s)).toEqual([key]); });

  it("a name only the server can't look up is a note, not a Problem", () => {
    const s = status({ dns: dns([], false) });
    expect(summary(s, NOW)).toBe("On");
    expect(warnings(s, NOW)[0]!.text).toContain("Test from this device");
  });

  it("expires soon from 21 days", () => {
    expect(keys(status({ expires: day(21) }))).toEqual(["expires_soon"]);
    expect(keys(status({ expires: day(22) }))).toEqual([]);
  });

  it("warns about no address when the served certificate names no host, but not when there is none to read", () => {
    expect(keys(status({ names: [], address: null, dns: null }))).toEqual(["no_address"]);
    const unread = status({ state: "error", problem: "cert_missing", names: [], expires: null, address: null, dns: null });
    expect(keys(unread)).toEqual(["problem"]);
  });

  it("does not call an unknown own address elsewhere", () => {
    expect(keys(status({ dns: dns(["192.168.1.9"], null) }))).toEqual([]);
  });

  it("asks for a restart only when the server is not serving HTTPS", () => {
    expect(text(status({ state: "error", problem: "cert_unreadable" }))).toMatch(/certificate or key.*restart RoomEncore/);
    expect(text(status({ problem: "cert_unreadable" }))).toMatch(/old certificate is still served.*no restart/);
  });
});

describe("summary", () => {
  it("says Off, On or Problem", () => {
    expect(summary(off, NOW)).toBe("Off");
    expect(summary(status(), NOW)).toBe("On");
    expect(summary({ ...off, state: "external", address: ADDR }, NOW)).toBe("On");
    expect(summary(status({ expires: day(5) }), NOW)).toBe("On");
    expect(summary(status({ expires: day(-5) }), NOW)).toBe("Problem");
    expect(summary(status({ state: "error", problem: null }), NOW)).toBe("Problem");
    expect(summary(status({ dns: dns(["192.168.1.9"], false) }), NOW)).toBe("Problem");
  });
});

const tick = () => new Promise((r) => setTimeout(r));
async function mount(s: HttpsStatus | Error, probe: (url: string) => Promise<unknown> = async () => {}) {
  const el = document.createElement("re-https") as HttpsSheet;
  const api = { httpsStatus: vi.fn(async () => { if (s instanceof Error) throw s; return s; }) };
  Object.assign(el, { api, probe, now: () => NOW, open: true });
  document.body.append(el);
  await tick(); await el.updateComplete;
  return { el, api };
}
const body = (el: HttpsSheet) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
const button = (el: HttpsSheet, label: string) =>
  [...el.shadowRoot!.querySelectorAll("button")].find((b) => b.textContent!.trim() === label)!;
async function test(el: HttpsSheet) { button(el, "Test from this device").click(); await tick(); await el.updateComplete; }

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-https>", () => {
  it("off lists what is needed and links to the guide", async () => {
    const { el } = await mount(off);
    expect(body(el)).toContain("A name");
    expect(body(el)).toContain("A certificate");
    expect(body(el)).toContain("ROOMENCORE_CERTFILE");
    expect(el.shadowRoot!.querySelector("a")!.getAttribute("href"))
      .toBe("https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/https.md");
    expect(button(el, "Test from this device")).toBeUndefined();
  });

  it("shows the address as a link and each warning", async () => {
    const { el } = await mount(status({ expires: day(3) }));
    expect(el.shadowRoot!.querySelector(`a[href="${ADDR}"]`)).not.toBeNull();
    expect(body(el)).toContain("expires on 2026-12-19");
  });

  it("probes the health route and reports success", async () => {
    const probe = vi.fn(async () => {});
    const { el } = await mount(status(), probe);
    await test(el);
    expect(probe).toHaveBeenCalledWith(`${ADDR}/api/v1/health`);
    expect(body(el)).toContain("This device can open the address");
  });

  it("names the causes when this device can't open the address", async () => {
    const { el } = await mount(status(), async () => { throw new TypeError("failed"); });
    await test(el);
    expect(body(el)).toContain("This device can't open the address");
    for (const cause of ["not trusted", "router", "name"]) expect(body(el)).toContain(cause);
  });

  it("offers no device test when the server answers over http only", async () => {
    const { el } = await mount(status({ state: "error", problem: "key_mismatch" }));
    expect(button(el, "Test from this device")).toBeUndefined();
  });

  it("gives the default probe a time limit", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response());
    vi.stubGlobal("fetch", fetch);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const el = document.createElement("re-https") as HttpsSheet;
    await el.probe(ADDR);
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetch).toHaveBeenCalledWith(ADDR, { mode: "no-cors", signal: timeout.mock.results[0]!.value });
    vi.unstubAllGlobals();
    timeout.mockRestore();
  });

  it("says so when the status can't be read", async () => {
    const { el } = await mount(new Error("404"));
    expect(body(el)).toContain("Couldn't check HTTPS");
  });

  it("asks again each time it opens, and fires close", async () => {
    const { el, api } = await mount(status());
    let closed = 0;
    el.addEventListener("close", () => closed++);
    button(el, "Close").click();
    el.open = false; await el.updateComplete;
    el.open = true; await el.updateComplete;
    expect(closed).toBe(1);
    expect(api.httpsStatus).toHaveBeenCalledTimes(2);
  });
});
