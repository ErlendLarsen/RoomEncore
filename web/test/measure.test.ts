import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { dockClearance, watchHeight } from "../src/measure";
import { household, storeWith } from "./fixtures";

/** A ResizeObserver the test fires by hand. */
class Fake {
  static all: Fake[] = [];
  disconnect = vi.fn();
  targets: Element[] = [];
  constructor(public cb: ResizeObserverCallback) { Fake.all.push(this); }
  observe(el: Element) { this.targets.push(el); }
  unobserve() {}
  fire() { this.cb([], this as unknown as ResizeObserver); }
}

const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;

beforeEach(() => { Fake.all = []; vi.stubGlobal("ResizeObserver", Fake); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

describe("dockClearance", () => {
  it("is the distance from the dock's top to the bottom of the view", () => {
    expect(dockClearance(rect(700, 140), 844)).toBe(144);
  });
  it("is 0 with no dock", () => { expect(dockClearance(null, 844)).toBe(0); });
  it("is 0 when the dock has no height", () => { expect(dockClearance(rect(700, 0), 844)).toBe(0); });
  it("is never negative", () => { expect(dockClearance(rect(900, 40), 844)).toBe(0); });
});

describe("watchHeight", () => {
  it("writes now, on each resize of the element, and stops", () => {
    const el = document.createElement("div");
    const host = document.createElement("div");
    let h = 120;
    const stop = watchHeight(el, host, "--x", () => h);
    expect(host.style.getPropertyValue("--x")).toBe("120px");
    h = 150;
    Fake.all[0]!.fire();
    expect(host.style.getPropertyValue("--x")).toBe("150px");
    stop();
    expect(Fake.all[0]!.disconnect).toHaveBeenCalled();
    h = 200;
    window.dispatchEvent(new Event("resize"));
    expect(host.style.getPropertyValue("--x")).toBe("150px");
  });
});

describe("re-app dock padding", () => {
  async function house() {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.attach(await storeWith(household()) as never);
    await el.updateComplete;
    return el;
  }

  it("follows the dock when the mini-player mounts", async () => {
    const vh = window.innerHeight;
    let dockTop = vh - 144;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("dock")) return rect(dockTop, vh - dockTop);
      if (this.localName === "re-app") return rect(0, vh);
      return rect(0, 0);
    });
    const el = await house();
    expect(el.style.getPropertyValue("--dock-h")).toBe("144px");
    dockTop = vh - 244;
    (el.shadowRoot!.querySelectorAll("nav button")[1] as HTMLElement).click();
    await el.updateComplete;
    for (const o of Fake.all) o.fire();
    expect(el.style.getPropertyValue("--dock-h")).toBe("244px");
  });

  it("measures the dock against the viewport when re-app is taller than it (standalone)", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("dock")) return rect(window.innerHeight - 140, 140);
      if (this.localName === "re-app") return rect(-500, window.innerHeight + 2000);
      return rect(0, 0);
    });
    const el = await house();
    expect(el.style.getPropertyValue("--dock-h")).toBe("140px");
  });

  it("measures the header from re-app's content top while scrolled", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.localName === "header") return rect(-200, 80); // scrolled 300px: content top is at -300
      if (this.localName === "re-app") return rect(100, 744);
      return rect(0, 0);
    });
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    Object.defineProperty(el, "scrollTop", { value: 300, configurable: true });
    el.attach(await storeWith(household()) as never);
    await el.updateComplete;
    expect(el.style.getPropertyValue("--head-h")).toBe("80px");
  });

  it("disconnects on removal", async () => {
    const el = await house();
    expect(Fake.all.length).toBeGreaterThan(0);
    el.remove();
    for (const o of Fake.all) expect(o.disconnect).toHaveBeenCalled();
  });
});
