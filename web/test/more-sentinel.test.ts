import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void;
let observers: Array<{ cb: Callback; observe: ReturnType<typeof vi.fn>; unobserve: ReturnType<typeof vi.fn> }> = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn();
    constructor(public cb: Callback) { observers.push(this as never); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

async function make() {
  await import("../src/views/more-sentinel");
  const el = document.createElement("re-more") as HTMLElement & { busy: boolean; failed: boolean; updateComplete: Promise<boolean> };
  const fired = vi.fn();
  el.addEventListener("more", fired);
  document.body.append(el);
  await el.updateComplete;
  return { el, fired };
}

describe("re-more", () => {
  it("asks once when it comes into view, not while busy or after a failure", async () => {
    const { el, fired } = await make();
    const see = () => observers[0]!.cb([{ isIntersecting: true }]);
    see();
    expect(fired).toHaveBeenCalledTimes(1);
    el.busy = true; await el.updateComplete;
    see();
    expect(fired).toHaveBeenCalledTimes(1);
    el.busy = false; el.failed = true; await el.updateComplete;
    see();
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("watches the scroll container it sits in, so it still loads ahead there", async () => {
    let root: Element | Document | null | undefined;
    vi.stubGlobal("IntersectionObserver", class {
      observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn();
      constructor(_: Callback, o?: IntersectionObserverInit) { root = o?.root; }
    });
    await import("../src/views/more-sentinel");
    const box = document.createElement("div");
    box.style.overflowY = "auto";
    const inner = document.createElement("div");
    inner.attachShadow({ mode: "open" }).append(document.createElement("re-more"));
    box.append(inner);
    document.body.append(box);
    expect(root).toBe(box);
  });

  it("ignores being out of view", async () => {
    const { fired } = await make();
    observers[0]!.cb([{ isIntersecting: false }]);
    expect(fired).not.toHaveBeenCalled();
  });

  it("looks again when a page finishes, in case the end is still in view", async () => {
    const { el } = await make();
    el.busy = true; await el.updateComplete;
    el.busy = false; await el.updateComplete;
    expect(observers[0]!.unobserve).toHaveBeenCalled();
    expect(observers[0]!.observe).toHaveBeenCalledTimes(2);
  });

  it("a failure shows a button that asks again", async () => {
    const { el, fired } = await make();
    el.failed = true; await el.updateComplete;
    el.shadowRoot!.querySelector("button")!.click();
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("keeps one height whether idle or loading, so the page does not jump", async () => {
    const { el } = await make();
    const css = (el.constructor as unknown as { styles: Array<{ cssText?: string }> }).styles.map((s) => s.cssText ?? "").join("");
    expect(css).toContain("height: 64px");
  });
});

describe("re-more without IntersectionObserver", () => {
  it("is a Show more button", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("IntersectionObserver", undefined);
    const { el, fired } = await make();
    const b = el.shadowRoot!.querySelector("button")!;
    expect(b.textContent).toContain("Show more");
    b.click();
    expect(fired).toHaveBeenCalledTimes(1);
  });
});
