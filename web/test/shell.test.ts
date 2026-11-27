import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { connState, statusCorner } from "../src/views/status-corner";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { household, storeWith } from "./fixtures";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { destinations, titleOf } from "../src/destinations";

const themeCss = readFileSync(resolve(__dirname, "../src/theme.css"), "utf8");

describe("destinations", () => {
  it("standalone has four destinations in order", () => {
    expect(destinations(false).map((d) => d.tab)).toEqual(["home", "books", "discover", "system"]);
    expect(destinations(false).map((d) => d.label)).toEqual(["Home", "Library", "Discover", "System"]);
  });
  it("house keeps its own tabs", () => {
    expect(destinations(true).map((d) => d.label)).toEqual(["Playing", "Search", "Library"]);
  });
  it("titleOf names the search route", () => {
    expect(titleOf("search", false)).toBe("Search");
    expect(titleOf("home", true)).toBe("Playing");
  });
  it("adds the two large spacing tokens", () => {
    expect(themeCss).toContain("--s6: 32px");
    expect(themeCss).toContain("--s7: 48px");
  });
});

afterEach(() => { document.body.innerHTML = ""; });

async function mount(house = false) {
  const el = document.createElement("re-app") as AppRoot;
  el.house = house;
  document.body.append(el);
  el.attach(await storeWith(household()) as never);
  await el.updateComplete;
  return el;
}
const navTexts = (el: AppRoot) => [...el.shadowRoot!.querySelectorAll("nav button")].map((b) => b.textContent!.trim());
const go = async (el: AppRoot, i: number) => {
  (el.shadowRoot!.querySelectorAll("nav button")[i] as HTMLElement).click();
  await el.updateComplete;
};
const rows = (el: AppRoot) => [...el.shadowRoot!.querySelector("re-placeholder")!.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")];
const sheet = (el: AppRoot) => (el as unknown as { sheet: string }).sheet;

describe("re-app destinations", () => {
  it("standalone nav shows Home, Library, Discover, System", async () => {
    expect(navTexts(await mount())).toEqual(["Home", "Library", "Discover", "System"]);
  });
  it("Discover is a placeholder linking to Music services", async () => {
    const el = await mount();
    await go(el, 2);
    expect(el.shadowRoot!.querySelector("re-placeholder")).not.toBeNull();
    const row = rows(el).find((b) => b.textContent!.includes("Music services"))!;
    row.click();
    await el.updateComplete;
    expect(sheet(el)).toBe("services");
  });
  it("System links rooms, accounts, automations and settings", async () => {
    const el = await mount();
    await go(el, 3);
    await el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("re-placeholder")!.updateComplete;
    expect(rows(el).map((b) => b.textContent!.trim())).toEqual(["Rooms and grouping", "Accounts", "Automations", "Settings"]);
    rows(el)[0]!.click();
    await el.updateComplete;
    expect(sheet(el)).toBe("group");
  });
  it("house mode keeps Playing, Search, Library", async () => {
    const t = navTexts(await mount(true)).join(" ");
    expect(t).toContain("Playing");
    expect(t).toContain("Search");
    expect(t).toContain("Library");
    expect(t).not.toContain("Discover");
  });
});

class FakeRO {
  constructor(public cb: ResizeObserverCallback) {}
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe("search button", () => {
  let size = { width: 402, height: 874 };
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", FakeRO);
    vi.spyOn(window, "innerHeight", "get").mockImplementation(() => size.height);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return (this.localName === "re-app" ? { ...size, top: 0, bottom: size.height } : { width: 0, height: 0, top: 0, bottom: 0 }) as DOMRect;
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function mountAt(width: number, height: number, house = false) {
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
  const click = async (el: AppRoot, s: string) => { ($(el, s) as HTMLElement).click(); await el.updateComplete; };
  const libraryButton = (el: AppRoot) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav button")].find((b) => b.textContent!.trim() === "Library")!;

  it("phone, compact and split: search button in the header before the gear", async () => {
    for (const [w, h] of [[390, 844], [340, 600], [800, 1000]] as const) {
      const el = await mountAt(w, h);
      const btn = $(el, "header [data-open-search]")!;
      expect(btn, `${w}x${h}`).not.toBeNull();
      expect(btn.getAttribute("aria-label")).toBe("Search");
      expect(btn.nextElementSibling!.classList.contains("gear")).toBe(true);
      expect($(el, "nav [data-open-search]")).toBeNull();
      expect(getComputedStyle(btn).marginLeft, `${w}x${h}`).toBe("auto");
      document.body.innerHTML = "";
    }
  });
  it("wide: Search is the first side-menu item", async () => {
    const el = await mountAt(1280, 800);
    expect($(el, "nav button:first-child")!.hasAttribute("data-open-search")).toBe(true);
    expect($(el, "header [data-open-search]")).toBeNull();
  });
  it("search opens the full-screen page and no destination is current", async () => {
    for (const [w, h] of [[390, 844], [1280, 800]] as const) {
      const el = await mountAt(w, h);
      await click(el, "[data-open-search]");
      expect($(el, ".push[data-search] re-search-page"), `${w}x${h}`).not.toBeNull();
      const current = [...el.shadowRoot!.querySelectorAll("nav button[aria-current=page]")];
      if (w === 1280) {
        expect(current).toHaveLength(1);
        expect(current[0]!.hasAttribute("data-open-search")).toBe(true);
      } else {
        expect(current).toHaveLength(0);
      }
      document.body.innerHTML = "";
    }
  });
  it("a destination leaves search", async () => {
    for (const [w, h] of [[390, 844], [1280, 800]] as const) {
      const el = await mountAt(w, h);
      await click(el, "[data-open-search]");
      libraryButton(el).click();
      await el.updateComplete;
      expect($(el, "re-library"), `${w}x${h}`).not.toBeNull();
      expect($(el, ".push[data-search]")).toBeNull();
      document.body.innerHTML = "";
    }
  });
  it("house mode has no search button", async () => {
    const el = await mountAt(390, 844, true);
    expect($(el, "[data-open-search]")).toBeNull();
  });
});

describe("status corner", () => {
  it("connState maps offline flag and navigator state", () => {
    expect(connState(false)).toBe("online");
    expect(connState(true, false)).toBe("offline");
    expect(connState(true, true)).toBe("reconnecting");
  });
  it("shows the state beside the pill and keeps the pill clickable", () => {
    const host = document.createElement("div");
    const fn = vi.fn();
    render(statusCorner("Kitchen", "reconnecting", fn), host);
    expect(host.querySelector("[role=status]")!.textContent).toContain("Reconnecting");
    (host.querySelector(".pill") as HTMLElement).click();
    expect(fn).toHaveBeenCalled();
  });
  it("says Offline when offline and nothing when online", () => {
    const host = document.createElement("div");
    render(statusCorner(undefined, "offline", () => {}), host);
    expect(host.querySelector("[role=status]")!.textContent).toContain("Offline");
    expect(host.querySelector(".pill")!.getAttribute("aria-label")).toBe("Choose room: none");
    render(statusCorner("Kitchen", "online", () => {}), host);
    expect(host.querySelector("[role=status]")).toBeNull();
  });
});
