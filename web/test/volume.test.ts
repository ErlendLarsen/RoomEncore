import { beforeEach, describe, expect, it } from "vitest";
import "../src/views/volume";
import type { Volume } from "../src/views/volume";

function ptr(type: string, x: number, id = 1, y = 0, button = 0): Event {
  const init = { clientX: x, clientY: y, pointerId: id, button, bubbles: true, composed: true };
  return typeof PointerEvent !== "undefined" ? new PointerEvent(type, init) : new MouseEvent(type, init);
}

function touch(type: string, x: number, y: number): Event {
  const e = new Event(type, { bubbles: true, composed: true, cancelable: true });
  Object.defineProperty(e, "touches", { value: [{ clientX: x, clientY: y }] });
  return e;
}

async function mount(value: number, disabled = false) {
  const el = document.createElement("re-volume") as Volume;
  el.value = value;
  el.disabled = disabled;
  el.setAttribute("label", "Volume for Kitchen");
  el.getBoundingClientRect = () => ({ width: 200, height: 40, left: 0, top: 0, right: 200, bottom: 40, x: 0, y: 0, toJSON() {} }) as DOMRect;
  document.body.append(el);
  await el.updateComplete;
  const seen: number[] = [];
  el.addEventListener("volume", (e) => seen.push((e as CustomEvent<number>).detail));
  return { el, seen };
}

const key = (el: Volume, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

describe("<re-volume>", () => {
  beforeEach(() => { document.body.innerHTML = ""; });

  it("exposes the value as a plain number, so a line variant can place its thumb inside the track", async () => {
    const { el } = await mount(30);
    expect(el.style.getPropertyValue("--val")).toBe("30");
  });

  it("tap does nothing", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 150));
    el.dispatchEvent(ptr("pointerup", 150));
    expect(seen).toEqual([]);
  });

  it("drag is relative", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 10));
    el.dispatchEvent(ptr("pointermove", 16));
    expect(seen).toEqual([]);
    el.dispatchEvent(ptr("pointermove", 116));
    expect(seen.at(-1)).toBe(80);
  });

  it("small move emits nothing", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 100));
    el.dispatchEvent(ptr("pointermove", 104));
    el.dispatchEvent(ptr("pointerup", 104));
    expect(seen).toEqual([]);
  });

  it("vertical scroll never starts a drag", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 100, 1, 100));
    el.dispatchEvent(ptr("pointermove", 103, 1, 120));
    el.dispatchEvent(ptr("pointermove", 160, 1, 121));
    el.dispatchEvent(ptr("pointerup", 160, 1, 121));
    expect(seen).toEqual([]);
  });

  it("keeps the dragged value on cancel and stops following", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 6));
    el.dispatchEvent(ptr("pointermove", 46));
    expect(seen.at(-1)).toBe(50);
    el.dispatchEvent(ptr("pointercancel", 46));
    el.dispatchEvent(ptr("pointermove", 90));
    expect(seen).toEqual([50]);
  });

  it("stops on lostpointercapture", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 6));
    el.dispatchEvent(ptr("pointermove", 46));
    el.dispatchEvent(ptr("lostpointercapture", 46));
    el.dispatchEvent(ptr("pointermove", 90));
    expect(seen).toEqual([50]);
  });

  it("claims a sideways touch so a parent scroller cannot take it", async () => {
    const { el } = await mount(30);
    el.dispatchEvent(touch("touchstart", 100, 100));
    const first = touch("touchmove", 103, 101);
    el.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true);
    const later = touch("touchmove", 103, 140);
    el.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(true);
  });

  it("leaves an upright touch to the page", async () => {
    const { el } = await mount(30);
    el.dispatchEvent(touch("touchstart", 100, 100));
    const first = touch("touchmove", 101, 104);
    el.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
    const later = touch("touchmove", 160, 104);
    el.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });

  it("does not claim touches while disabled", async () => {
    const { el } = await mount(30, true);
    el.dispatchEvent(touch("touchstart", 100, 100));
    const first = touch("touchmove", 110, 100);
    el.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
  });

  it("ignores non-primary buttons", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0, 1, 0, 2));
    el.dispatchEvent(ptr("pointermove", 6));
    el.dispatchEvent(ptr("pointermove", 100));
    expect(seen).toEqual([]);
  });

  it("disabling mid-drag ends the drag", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 6));
    el.disabled = true;
    el.dispatchEvent(ptr("pointermove", 100));
    expect(seen).toEqual([]);
  });

  it("clamps", async () => {
    const a = await mount(90);
    a.el.dispatchEvent(ptr("pointerdown", 0));
    a.el.dispatchEvent(ptr("pointermove", 6));
    a.el.dispatchEvent(ptr("pointermove", 200));
    expect(a.seen.at(-1)).toBe(100);
    const b = await mount(5);
    b.el.dispatchEvent(ptr("pointerdown", 0));
    b.el.dispatchEvent(ptr("pointermove", -6));
    b.el.dispatchEvent(ptr("pointermove", -200));
    expect(b.seen.at(-1)).toBe(0);
  });

  it("ignores value prop while dragging", async () => {
    const { el } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 6));
    el.dispatchEvent(ptr("pointermove", 46));
    await el.updateComplete;
    expect(el.getAttribute("aria-valuenow")).toBe("50");
    el.value = 20;
    await el.updateComplete;
    expect(el.getAttribute("aria-valuenow")).toBe("50");
    el.dispatchEvent(ptr("pointerup", 40));
    el.value = 20;
    await el.updateComplete;
    expect(el.getAttribute("aria-valuenow")).toBe("20");
  });

  it("ignores a second pointer", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0, 1));
    el.dispatchEvent(ptr("pointermove", 6, 1));
    el.dispatchEvent(ptr("pointermove", 46, 1));
    expect(seen.at(-1)).toBe(50);
    el.dispatchEvent(ptr("pointerdown", 100, 2));
    el.dispatchEvent(ptr("pointermove", 120, 2));
    el.dispatchEvent(ptr("pointerup", 120, 2));
    expect(seen).toEqual([50]);
    el.dispatchEvent(ptr("pointermove", 66, 1));
    expect(seen.at(-1)).toBe(60);
  });

  it("keys", async () => {
    const { el, seen } = await mount(50);
    key(el, "ArrowRight"); expect(seen.at(-1)).toBe(52);
    key(el, "ArrowLeft"); expect(seen.at(-1)).toBe(50);
    key(el, "PageUp"); expect(seen.at(-1)).toBe(60);
    key(el, "Home"); expect(seen.at(-1)).toBe(0);
    key(el, "End"); expect(seen.at(-1)).toBe(100);
  });

  it("is an accessible slider", async () => {
    const { el } = await mount(42);
    expect(el.getAttribute("role")).toBe("slider");
    expect(el.getAttribute("aria-valuemin")).toBe("0");
    expect(el.getAttribute("aria-valuemax")).toBe("100");
    expect(el.getAttribute("aria-valuenow")).toBe("42");
    expect(el.getAttribute("aria-label")).toBe("Volume for Kitchen");
  });

  it("disabled emits nothing", async () => {
    const { el, seen } = await mount(30, true);
    expect(el.getAttribute("aria-disabled")).toBe("true");
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 100));
    key(el, "ArrowRight");
    expect(seen).toEqual([]);
  });

  it("lets the page scroll vertically (touch-action: pan-y)", async () => {
    const { Volume } = await import("../src/views/volume");
    const css = String((Volume.styles as { cssText?: string }).cssText ?? Volume.styles);
    expect(css).toContain("touch-action: pan-y");
  });
});
