import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import type { MediaItem } from "@roomencore/client";
import { layoutStyles } from "../src/layout-styles";
import { loadAppearance, APPEARANCE_KEY } from "../src/appearance";
import { group, household, storeWith } from "./fixtures";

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
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; localStorage.clear(); });

async function mount(width: number, height: number, house = false, api: unknown = null) {
  size = { width, height };
  const el = document.createElement("re-app") as AppRoot;
  el.house = house;
  document.body.append(el);
  el.attach(await storeWith(household()) as never, null, api as never);
  await el.updateComplete;
  await el.updateComplete;
  return el;
}

const $ = (el: AppRoot, s: string) => el.shadowRoot!.querySelector(s);
const tab = async (el: AppRoot, i: number) => {
  (el.shadowRoot!.querySelectorAll("nav button:not([data-open-search])")[i] as HTMLElement).click();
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

  it("phone: the pill shows on Home too, and Home has no now-playing card", async () => {
    const el = await mount(402, 874);
    expect($(el, ".panes")).toBeNull();
    expect($(el, "re-mini-player")).not.toBeNull();
    expect($(el, "re-mini-player")!.hasAttribute("bar")).toBe(false);
    await ($(el, "re-home") as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
    expect($(el, "re-home")!.shadowRoot!.querySelector(".now")).toBeNull();
    await tab(el, 1);
    expect($(el, "re-mini-player")).not.toBeNull();
  });

  it("split: Home beside the inline queue, then beside the tab", async () => {
    localStorage.setItem(APPEARANCE_KEY, '{"queue":true}');
    const el = await mount(669, 951);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-queue[inline]")).not.toBeNull();
    await tab(el, 2);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-discover")).not.toBeNull();
    await tab(el, 1);
    expect($(el, ".pane.side")).toBeNull();
    expect($(el, ".pane.main re-library")).not.toBeNull();
  });

  it("split: the bar shows under the panes", async () => {
    const el = await mount(669, 951);
    expect($(el, ".dock re-mini-player[bar]")).not.toBeNull();
  });

  it("wide: the bar shows, so the Home pane drops its card (no track twice)", async () => {
    localStorage.setItem(APPEARANCE_KEY, '{"queue":true}');
    const el = await mount(1440, 900);
    expect($(el, ".pane.side re-home")).not.toBeNull();
    expect($(el, ".pane.main re-queue[inline]")).not.toBeNull();
    expect($(el, "re-mini-player[bar]")).not.toBeNull();
    await ($(el, "re-home") as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
    expect($(el, ".pane.side re-home")!.shadowRoot!.querySelector(".now")).toBeNull();
  });

  it("split with nothing playing: no bar, so the Home pane keeps its quiet card", async () => {
    size = { width: 669, height: 951 };
    const el = document.createElement("re-app") as AppRoot;
    document.body.append(el);
    el.attach(await storeWith(household(group({ track: null, playback: "stopped" }))) as never, null, null as never);
    await el.updateComplete; await el.updateComplete;
    await ($(el, "re-home") as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
    expect($(el, "re-home")!.shadowRoot!.querySelector(".now")).not.toBeNull();
  });

  const inset = (left: number, right: number) => {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((e: Element, p?: string | null) =>
      (e as HTMLElement).dataset?.reInsets !== undefined
        ? ({ paddingLeft: `${left}px`, paddingTop: `${right}px` } as CSSStyleDeclaration) : real(e, p));
  };

  it.each([[466, 678, 0, 84, "right"], [678, 466, 84, 0, "left"], [951, 669, 0, 84, "right"]] as const)(
    "%ix%i with insets %i/%i puts the tabs in the %s column", async (w, h, l, r, side) => {
      inset(l, r);
      expect((await mount(w, h)).getAttribute("rail")).toBe(side);
    });

  it.each([
    ["a notched phone held sideways", 874, 402, 47, 47, false],
    ["House mode", 466, 678, 0, 84, true],
    ["the wide layout", 1440, 900, 0, 84, false],
  ] as const)("no rail for %s", async (_, w, h, l, r, house) => {
    inset(l, r);
    expect((await mount(w, h, house)).hasAttribute("rail")).toBe(false);
  });

  it("House mode keeps its own design at every width", async () => {
    const el = await mount(1440, 900, true);
    expect(el.getAttribute("layout")).toBe("wide");
    expect($(el, ".panes")).toBeNull();
    expect($(el, "re-house-home")).not.toBeNull();
    expect($(el, "re-mini-player")).toBeNull();
  });

  it("stops watching on removal", async () => {
    const el = await mount(669, 951);
    el.remove();
    for (const o of Fake.all) expect(o.disconnect).toHaveBeenCalled();
  });
});

describe("queue toggle", () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
  const toggle = (el: AppRoot) => $(el, "header [data-queue-toggle]") as HTMLElement | null;
  const click = async (el: AppRoot) => { toggle(el)!.click(); await el.updateComplete; };

  it.each([[669, 951], [1440, 900]])("%i: Home hides the queue by default", async (w, h) => {
    const el = await mount(w, h);
    expect($(el, ".panes[data-solo]")).not.toBeNull();
    expect($(el, "re-queue[inline]")).toBeNull();
    expect($(el, ".pane.side")).not.toBeNull();
    expect(toggle(el)!.getAttribute("aria-label")).toBe("Show queue");
    expect(toggle(el)!.getAttribute("aria-pressed")).toBe("false");
  });

  it.each([[669, 951], [1440, 900]])("%i: toggle sits before Settings and the first right-hand button has margin-left auto", async (w, h) => {
    const el = await mount(w, h);
    const btns = [...el.shadowRoot!.querySelectorAll<HTMLElement>("header button.gear")];
    const names = btns.map((b) => b.hasAttribute("data-open-search") ? "search" : b.hasAttribute("data-queue-toggle") ? "queue" : "settings");
    expect(names).toEqual(w < 1000 ? ["search", "queue", "settings"] : ["queue", "settings"]);
    expect(getComputedStyle(btns[0]!).marginLeft).toBe("auto");
    expect(getComputedStyle(btns[1]!).marginLeft).not.toBe("auto");
  });

  it("only on Home, and never in House mode or on phone", async () => {
    const el = await mount(669, 951);
    await tab(el, 1);
    expect(toggle(el)).toBeNull();
    document.body.innerHTML = "";
    expect(toggle(await mount(402, 874))).toBeNull();
    document.body.innerHTML = "";
    expect(toggle(await mount(1440, 900, true))).toBeNull();
  });

  it("click shows the inline queue and remembers it", async () => {
    const el = await mount(1440, 900);
    await click(el);
    expect($(el, "re-queue[inline]")).not.toBeNull();
    expect($(el, ".panes[data-solo]")).toBeNull();
    expect(toggle(el)!.getAttribute("aria-pressed")).toBe("true");
    expect(loadAppearance().queue).toBe(true);
    document.body.innerHTML = "";
    expect($(await mount(1440, 900), "re-queue[inline]")).not.toBeNull();
  });

  it("Library is full width without the Home pane; Discover keeps it", async () => {
    const el = await mount(1440, 900);
    await tab(el, 1);
    expect($(el, ".pane.side")).toBeNull();
    expect($(el, ".panes[data-solo]")).not.toBeNull();
    await tab(el, 2);
    expect($(el, ".pane.side")).not.toBeNull();
    expect($(el, ".panes[data-solo]")).toBeNull();
  });

  it("works when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    const el = await mount(1440, 900);
    expect($(el, "re-queue[inline]")).toBeNull();
    await click(el);
    expect($(el, "re-queue[inline]")).not.toBeNull();
  });

  it("styles the solo grid", () => {
    const css = layoutStyles.cssText.replace(/\s+/g, " ");
    expect(css).toMatch(/\.panes\[data-solo\]\s*\{[^}]*minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.panes\[data-solo\]\[data-spare\]\s*\{[^}]*minmax\(280px, 4fr\)/);
  });
});

describe("layout styles", async () => {
  const { layoutStyles } = await import("../src/layout-styles");
  const text = layoutStyles.cssText.replace(/\s+/g, " ");
  it("has compact, split and wide rules, House compact, the side nav and the content cap", () => {
    expect(text).toContain(":host([layout=compact]:not([house])) h1 { font-size: 26px");
    expect(text).toContain(":host([layout=compact][house]) nav button i");
    expect(text).toMatch(/:host\(\[layout=split\]:not\(\[house\]\)\)/);
    expect(text).toMatch(/:host\(\[layout=wide\]:not\(\[house\]\)\) nav \{ position: fixed/);
    expect(text).toMatch(/:host\(\[layout=wide\]:not\(\[house\]\)\) \.stage\s*\{[^}]*padding-right:\s*calc\(var\(--sa-r\) \+ var\(--side-w\)\)/);
    expect(text).toMatch(/:host\(\[layout=wide\]:not\(\[house\]\)\) nav\s*\{[^}]*right:\s*calc\(var\(--sa-r\) \+ var\(--s3\)\)/);
    expect(text).not.toMatch(/\.stage\s*\{[^}]*padding-left:\s*calc\(var\(--sa-l\) \+ var\(--side-w\)\)/);
    expect(text).toContain("max-width: 1440px");
    expect(text).toContain("clamp(16px, 3vw, 40px)");
  });
  it("wide dock clears the right menu", () => {
    expect(text).toMatch(/:host\(\[layout=wide\]:not\(\[house\]\)\) \.dock\s*\{[^}]*right:\s*calc\(var\(--sa-r\) \+ var\(--side-w\) \+ var\(--gut\)\)/);
  });
  it("keeps wide content beside the nav and the side pane from scrolling sideways", () => {
    expect(text).toMatch(/:host\(\[layout=wide\]:not\(\[house\]\)\) main \{[^}]*margin: 0;/);
    expect(text).toMatch(/\.pane\.side, \.pane\.spare \{[^}]*min-width: 0;[^}]*overflow-x: hidden;[^}]*--bleed: 0px/);
  });
});

describe("header height outside House mode", () => {
  it("is the sticky header's own height, whatever the page scroll", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.localName === "header") return { top: 0, bottom: 52, height: 52, width: 669 } as DOMRect;
      if (this.localName === "re-app") return { top: -900, bottom: 2000, height: 2900, width: 669 } as DOMRect;
      return { top: 0, bottom: 0, height: 0, width: 0 } as DOMRect;
    });
    const el = document.createElement("re-app") as AppRoot;
    document.body.append(el);
    el.attach(await storeWith(household()) as never);
    await el.updateComplete;
    await el.updateComplete;
    expect(el.style.getPropertyValue("--head-h")).toBe("52px");
  });
});

const fav = (id: string, queueable: boolean): MediaItem => ({
  id, title: id, subtitle: null, art_url: null, kind: queueable ? "favorite" : "station", service: "Sonos", uri: `u:${id}`, metadata: null, queueable,
});
/** Any API call not named never settles. */
const favApi = (favorites: () => Promise<MediaItem[]>) =>
  new Proxy({ favorites: vi.fn(favorites) }, { get: (t, k) => (k in t ? (t as never)[k] : typeof k === "string" && /^[a-z]+$/i.test(k) && k !== "then" ? vi.fn(() => new Promise(() => {})) : undefined) });
const FAVS = () => Promise.resolve([fav("a", true), fav("b", true), fav("r", false)]);
const spare = (el: AppRoot) => $(el, ".pane.spare re-spare-column") as (HTMLElement & { heading: string; items: MediaItem[] }) | null;
const resize = async (el: AppRoot, width: number) => {
  size = { width, height: 800 };
  window.dispatchEvent(new Event("resize"));
  await el.updateComplete; await el.updateComplete;
};
const settle = async (el: AppRoot) => { await new Promise((r) => setTimeout(r)); await el.updateComplete; await el.updateComplete; };

describe("re-app spare column", () => {
  afterEach(() => localStorage.clear());

  it("wide at 1280 shows Favourites as a third pane", async () => {
    const el = await mount(1280, 800, false, favApi(FAVS));
    await settle(el);
    expect($(el, ".panes[data-spare]")).not.toBeNull();
    expect(spare(el)!.heading).toBe("Favourites");
    expect(spare(el)!.items).toHaveLength(2);
  });

  it("wide under 1280 has two panes", async () => {
    const api = favApi(FAVS);
    const el = await mount(1279, 800, false, api);
    await settle(el);
    expect($(el, ".pane.spare")).toBeNull();
    expect($(el, ".panes[data-spare]")).toBeNull();
    expect(api.favorites).not.toHaveBeenCalled();
  });

  it("split and house never show it", async () => {
    expect($(await mount(900, 1000, false, favApi(FAVS)), ".pane.spare")).toBeNull();
    document.body.innerHTML = "";
    const el = await mount(1400, 900, true, favApi(FAVS));
    await settle(el);
    expect($(el, ".pane.spare")).toBeNull();
  });

  it("radio after side-change", async () => {
    const el = await mount(1300, 800, false, favApi(FAVS));
    await settle(el);
    el.dispatchEvent(new CustomEvent("side-change", { detail: "radio" }));
    await el.updateComplete;
    expect(spare(el)!.heading).toBe("Radio");
    expect(spare(el)!.items).toHaveLength(1);
    expect(loadAppearance().side).toBe("radio");
  });

  it("empty draws no column", async () => {
    const el = await mount(1300, 800, false, favApi(async () => []));
    await settle(el);
    expect($(el, ".pane.spare")).toBeNull();
    expect($(el, ".panes[data-spare]")).toBeNull();
  });

  it("failed load hides the column and retries", async () => {
    let n = 0;
    const api = favApi(async () => { if (n++ === 0) throw new Error("x"); return FAVS(); });
    const el = await mount(1300, 800, false, api);
    await settle(el);
    expect($(el, ".pane.spare")).toBeNull();
    await resize(el, 1100);
    await resize(el, 1300);
    await settle(el);
    expect(api.favorites).toHaveBeenCalledTimes(2);
    expect(spare(el)).not.toBeNull();
  });

  it("fetches once", async () => {
    const api = favApi(FAVS);
    const el = await mount(1300, 800, false, api);
    await settle(el);
    await resize(el, 1500); await resize(el, 1400); await resize(el, 1500);
    await settle(el);
    expect(api.favorites).toHaveBeenCalledTimes(1);
  });

  it("styles the third column", () => {
    const css = layoutStyles.cssText;
    expect(css).toMatch(/\.panes\[data-spare\]\s*\{[^}]*minmax\(280px, 4fr\)/);
    expect(css).toMatch(/\.pane\.spare[^{]*\{[^}]*position:\s*sticky/);
  });
});
