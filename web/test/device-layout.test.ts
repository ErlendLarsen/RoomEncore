import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceLayout, hasSpare, sideRail, watchLayout } from "../src/device-layout";

class Fake {
  static all: Fake[] = [];
  disconnect = vi.fn();
  constructor(public cb: ResizeObserverCallback) { Fake.all.push(this); }
  observe() {}
  unobserve() {}
  fire() { this.cb([], this as unknown as ResizeObserver); }
}

beforeEach(() => { Fake.all = []; vi.stubGlobal("ResizeObserver", Fake); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("deviceLayout", () => {
  it.each([
    [0, 0, "phone"], // not laid out yet
    [402, 874, "phone"], // iPhone portrait
    [440, 956, "phone"], // iPhone Pro Max
    [874, 402, "phone"], // iPhone landscape: too short for two panes
    [466, 678, "compact"], // iPhone Duo closed (simulator profile)
    [466, 560, "compact"], // the same in Safari, under its toolbars
    [340, 900, "compact"], // very narrow
    [375, 590, "compact"], // a short phone (squat window)
    [669, 951, "split"], // iPhone Duo open
    [820, 1180, "split"], // iPad portrait
    [600, 500, "split"],
    [1023, 700, "split"],
    [1024, 768, "wide"],
    [1180, 820, "wide"], // iPad landscape
    [1440, 900, "wide"],
  ])("%i×%i is %s", (w, h, want) => { expect(deviceLayout(w, h)).toBe(want); });
});

describe("sideRail: a side column the system keeps (iPhone Duo)", () => {
  it.each([
    [0, 84, "right"], [84, 0, "left"], [0, 70, "right"],
    [0, 0, null], [0, 69, null],
    [47, 47, null], [59, 59, null], // notched phone held sideways: both sides
    [84, 40, null],
  ])("left %i, right %i is %s", (l, r, want) => { expect(sideRail(l, r)).toBe(want); });
});

describe("hasSpare", () => {
  it.each([["wide", 1279, false], ["wide", 1280, true], ["split", 1300, false]] as const)(
    "%s at %i is %s", (l, w, want) => { expect(hasSpare(l, w)).toBe(want); });
});

describe("watchLayout", () => {
  it("sees the side column change sides (the Duo turned around)", () => {
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ width: 669, height: 900 } as DOMRect);
    watchLayout(el, () => {});
    const probe = document.querySelector<HTMLElement>("[data-re-insets]")!;
    // Left and right pad different axes, so a swap changes the box and the observer fires.
    expect(probe.style.cssText).toMatch(/padding-left:.*inset-left/);
    expect(probe.style.cssText).toMatch(/padding-top:.*inset-right/);
    probe.remove();
  });

  it("spare flips at 1280 only on wide", () => {
    const el = document.createElement("div");
    let w = 1100;
    vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => ({ width: w, height: 5000 }) as DOMRect);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const seen: string[] = [];
    watchLayout(el, (l, s) => seen.push(`${l}:${s}`));
    w = 1300; Fake.all[0]!.fire();
    w = 1310; Fake.all[0]!.fire();
    w = 900; Fake.all[0]!.fire();
    expect(seen).toEqual(["wide:false", "wide:true", "split:false"]);
  });

  it("reports on start, on element and window resizes, only on change, and stops", () => {
    const el = document.createElement("div");
    let w = 402;
    vi.spyOn(el, "getBoundingClientRect").mockImplementation(() => ({ width: w, height: 5000 }) as DOMRect);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(874);
    const seen: string[] = [];
    const stop = watchLayout(el, (l) => seen.push(l));
    expect(seen).toEqual(["phone"]);
    Fake.all[0]!.fire();
    expect(seen).toEqual(["phone"]);
    w = 1280;
    Fake.all[0]!.fire();
    w = 669;
    window.dispatchEvent(new Event("resize"));
    expect(seen).toEqual(["phone", "wide", "split"]);
    stop();
    expect(Fake.all[0]!.disconnect).toHaveBeenCalled();
    w = 402;
    window.dispatchEvent(new Event("resize"));
    expect(seen).toEqual(["phone", "wide", "split"]);
  });

  it("uses the visible height when the element is taller than the window", () => {
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ width: 466, height: 3000 } as DOMRect);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(678);
    const seen: string[] = [];
    watchLayout(el, (l) => seen.push(l))();
    expect(seen).toEqual(["compact"]);
  });

  it("two screens side by side are one split layout, however wide they are together", () => {
    expect(deviceLayout(1114, 720, 2)).toBe("split");
    expect(deviceLayout(1114, 720)).toBe("wide");
    expect(deviceLayout(540, 720, 2)).toBe("compact"); // one screen of it: nothing to split
  });
});
