import { beforeEach, describe, expect, it } from "vitest";
import "../src/views/volume";
import type { Volume } from "../src/views/volume";

function ptr(type: string, x: number, id = 1): Event {
  const init = { clientX: x, pointerId: id, bubbles: true, composed: true };
  return typeof PointerEvent !== "undefined" ? new PointerEvent(type, init) : new MouseEvent(type, init);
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

  it("tap does nothing", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 150));
    el.dispatchEvent(ptr("pointerup", 150));
    expect(seen).toEqual([]);
  });

  it("drag is relative", async () => {
    const { el, seen } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 10));
    el.dispatchEvent(ptr("pointermove", 110));
    expect(seen.at(-1)).toBe(80);
  });

  it("clamps", async () => {
    const a = await mount(90);
    a.el.dispatchEvent(ptr("pointerdown", 0));
    a.el.dispatchEvent(ptr("pointermove", 200));
    expect(a.seen.at(-1)).toBe(100);
    const b = await mount(5);
    b.el.dispatchEvent(ptr("pointerdown", 0));
    b.el.dispatchEvent(ptr("pointermove", -200));
    expect(b.seen.at(-1)).toBe(0);
  });

  it("ignores value prop while dragging", async () => {
    const { el } = await mount(30);
    el.dispatchEvent(ptr("pointerdown", 0));
    el.dispatchEvent(ptr("pointermove", 40));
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
    el.dispatchEvent(ptr("pointermove", 40, 1));
    expect(seen.at(-1)).toBe(50);
    el.dispatchEvent(ptr("pointerdown", 100, 2));
    el.dispatchEvent(ptr("pointermove", 120, 2));
    el.dispatchEvent(ptr("pointerup", 120, 2));
    expect(seen).toEqual([50]);
    el.dispatchEvent(ptr("pointermove", 60, 1));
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
