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
    let dockTop = 700;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("dock")) return rect(dockTop, 844 - dockTop);
      if (this.localName === "re-app") return rect(0, 844);
      return rect(0, 0);
    });
    const el = await house();
    expect(el.style.getPropertyValue("--dock-h")).toBe("144px");
    dockTop = 600;
    (el.shadowRoot!.querySelectorAll("nav button")[1] as HTMLElement).click();
    await el.updateComplete;
    for (const o of Fake.all) o.fire();
    expect(el.style.getPropertyValue("--dock-h")).toBe("244px");
  });

  it("disconnects on removal", async () => {
    const el = await house();
    expect(Fake.all.length).toBeGreaterThan(0);
    el.remove();
    for (const o of Fake.all) expect(o.disconnect).toHaveBeenCalled();
  });
});
