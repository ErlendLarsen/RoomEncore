import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { household, storeWith } from "./fixtures";

class Fake {
  static all: Fake[] = [];
  disconnect = vi.fn();
  constructor(public cb: ResizeObserverCallback) { Fake.all.push(this); }
  observe() {}
  unobserve() {}
  fire() { this.cb([], this as unknown as ResizeObserver); }
}

let size = { width: 402, height: 874 };
beforeEach(() => {
  Fake.all = [];
  vi.stubGlobal("ResizeObserver", Fake);
  vi.spyOn(window, "innerHeight", "get").mockImplementation(() => size.height);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return (this.localName === "re-app" ? { ...size, top: 0, bottom: size.height } : { width: 0, height: 0, top: 0, bottom: 0 }) as DOMRect;
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

async function mount(width: number, height: number, house = false) {
  size = { width, height };
  const el = document.createElement("re-app") as AppRoot;
  el.house = house;
  document.body.append(el);
  el.attach(await storeWith(household()) as never);
  await el.updateComplete;
  await el.updateComplete;
  return el;
}

const $ = (el: AppRoot, s: string) => el.shadowRoot!.querySelector(s);
const tab = async (el: AppRoot, i: number) => {
  (el.shadowRoot!.querySelectorAll("nav button")[i] as HTMLElement).click();
  await el.updateComplete;
};

describe("re-app device layouts", () => {
  it.each([[402, 874, "phone"], [466, 678, "compact"], [669, 951, "split"], [1440, 900, "wide"]])(
    "reflects layout for %i×%i as %s", async (w, h, want) => {
      expect((await mount(w, h)).getAttribute("layout")).toBe(want);
    });

  it("follows a resize", async () => {
    const el = await mount(402, 874);
    size = { width: 1280, height: 800 };
    window.dispatchEvent(new Event("resize"));
    await el.updateComplete;
    expect(el.getAttribute("layout")).toBe("wide");
  });

  it("phone: one pane, with the mini player off Home", async () => {
    const el = await mount(402, 874);
    expect($(el, ".panes")).toBeNull();
    await tab(el, 1);
    expect($(el, "re-mini-player")).not.toBeNull();
  });

  it("split: Home beside the inline queue, then beside the tab, and no mini player", async () => {
    const el = await mount(669, 951);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-queue[inline]")).not.toBeNull();
    await tab(el, 1);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-search")).not.toBeNull();
    expect($(el, "re-mini-player")).toBeNull();
    await tab(el, 2);
    expect($(el, ".pane.main re-library")).not.toBeNull();
  });

  it("wide: the same two panes", async () => {
    const el = await mount(1440, 900);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-queue[inline]")).not.toBeNull();
  });

  it("House mode keeps its own design at every width", async () => {
    const el = await mount(1440, 900, true);
    expect(el.getAttribute("layout")).toBe("wide");
    expect($(el, ".panes")).toBeNull();
    expect($(el, "re-house-home")).not.toBeNull();
  });

  it("stops watching on removal", async () => {
    const el = await mount(669, 951);
    el.remove();
    for (const o of Fake.all) expect(o.disconnect).toHaveBeenCalled();
  });
});
