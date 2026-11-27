import { afterEach, describe, expect, it } from "vitest";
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
