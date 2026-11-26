import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/pair-phone-sheet";
import type { PairPhoneSheet } from "../src/views/pair-phone-sheet";

const NOW = 1_790_000_000;
const code = (c = "042137", ttl = 300) => ({ code: c, expires_at: NOW + ttl, pair_url: `http://192.168.1.5:8584/#pair=${c}` });

const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };
const $ = (el: Element, s: string) => el.shadowRoot!.querySelector(s) as HTMLElement | null;
const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");

async function mount(api = { createPairingCode: vi.fn(async () => code()) }) {
  const el = document.createElement("re-pair-phone") as PairPhoneSheet;
  el.api = api as never;
  el.now = () => NOW * 1000;
  document.body.append(el);
  el.open = true;
  await tick(); await el.updateComplete;
  return { el, api };
}

afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); });

describe("<re-pair-phone>", () => {
  it("gets a code when opened and shows the digits, a QR and the time left", async () => {
    const { el, api } = await mount();
    expect(api.createPairingCode).toHaveBeenCalledTimes(1);
    expect($(el, ".digits")!.textContent!.replace(/\s/g, "")).toBe("042137");
    expect($(el, ".qr svg")).not.toBeNull();
    expect(text(el)).toContain("5:00");
  });

  it("says when the code has expired and gets a new one on request", async () => {
    const api = { createPairingCode: vi.fn(async () => code("111111", 0)) };
    const { el } = await mount(api);
    expect(text(el)).toContain("expired");
    expect($(el, ".qr")).toBeNull();
    api.createPairingCode.mockResolvedValue(code("222222"));
    ($(el, "button.new") as HTMLButtonElement).click();
    await tick(); await el.updateComplete;
    expect(api.createPairingCode).toHaveBeenCalledTimes(2);
    expect($(el, ".digits")!.textContent!.replace(/\s/g, "")).toBe("222222");
  });

  it("shows an error when the server says no", async () => {
    const { el } = await mount({ createPairingCode: vi.fn(async () => { throw new Error("down"); }) });
    expect($(el, ".err")!.textContent).toContain("Couldn't");
  });

  it("fires close", async () => {
    const { el } = await mount();
    const close = vi.fn();
    el.addEventListener("close", close);
    ($(el, "button.close") as HTMLButtonElement).click();
    expect(close).toHaveBeenCalled();
  });

  it("drops the old code on close, so reopening never shows a used one", async () => {
    let resolve!: (c: ReturnType<typeof code>) => void;
    const api = { createPairingCode: vi.fn(async () => code("111111")) };
    const { el } = await mount(api);
    el.open = false; await el.updateComplete;
    api.createPairingCode.mockImplementation(() => new Promise((r) => { resolve = r; }));
    el.open = true; await tick(); await el.updateComplete;
    expect($(el, ".digits")).toBeNull();
    expect(text(el)).toContain("Making a code");
    resolve(code("222222")); await tick(); await el.updateComplete;
    expect($(el, ".digits")!.textContent!.replace(/\s/g, "")).toBe("222222");
  });

  it("starts no countdown when closed before the code arrives", async () => {
    let resolve!: (c: ReturnType<typeof code>) => void;
    const api = { createPairingCode: vi.fn(() => new Promise((r) => { resolve = r; })) };
    const { el } = await mount(api as never);
    const spy = vi.spyOn(globalThis, "setInterval");
    el.open = false; await el.updateComplete;
    resolve(code()); await tick(); await el.updateComplete;
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
