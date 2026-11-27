import { afterEach, describe, expect, it } from "vitest";
import "../src/views/home-view";
import type { HomeView } from "../src/views/home-view";
import "../src/views/scenes-shelf";
import type { ScenesShelf } from "../src/views/scenes-shelf";
import { group, household, multiHousehold } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

async function home(track: boolean, nowCard = true) {
  const g = group(track ? {} : { track: null, playback: "stopped" });
  const el = document.createElement("re-home") as HomeView;
  el.nowCard = nowCard;
  el.state = household(g); el.group = g;
  document.body.append(el);
  await el.updateComplete;
  return el.shadowRoot!;
}

describe("Home with nothing playing", () => {
  it("shows a quiet card without a progress bar or play button", async () => {
    const r = await home(false);
    expect(r.querySelector(".now")?.textContent).toContain("Nothing playing");
    expect(r.querySelector(".now .bar")).toBeNull();
    expect(r.querySelector(".now .play, .now [aria-label=Play], .now [aria-label=Pause]")).toBeNull();
  });
  it("renders no card when nowCard is off", async () => {
    expect((await home(true, false)).querySelector(".now")).toBeNull();
    expect((await home(true)).querySelector(".now")).not.toBeNull();
  });
  it("keeps the bar while a track plays", async () => {
    expect((await home(true)).querySelector(".now .bar")).not.toBeNull();
  });
});

describe("Scenes with none saved", () => {
  it("shows one small New scene control and no heading or placeholder tile", async () => {
    const el = document.createElement("re-scenes") as ScenesShelf;
    el.scenes = []; el.canEdit = true;
    document.body.append(el);
    await el.updateComplete;
    const r = el.shadowRoot!;
    expect(r.querySelector("h2")).toBeNull();
    expect(r.querySelector(".row")).toBeNull();
    expect(r.querySelector("[data-new]")?.classList.contains("quiet")).toBe(true);
  });
});

describe("speaker tiles", () => {
  it("shrink to a narrow side pane instead of spilling past it", async () => {
    const { HomeView: H } = await import("../src/views/home-view");
    const text = (H.styles as { cssText: string }[]).map((s) => s.cssText).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("minmax(min(150px, 100%), 1fr)");
    expect(text).toMatch(/\.tile \{[^}]*min-width: 0/);
    expect(text).toContain(":host { display: grid; grid-template-columns: minmax(0, 1fr);");
  });
});

describe("Edit Home row", () => {
  async function mounted(editable: boolean, canEdit = true) {
    const g = group();
    const el = document.createElement("re-home") as HomeView;
    el.state = household(g); el.group = g; el.editable = editable; el.canEdit = canEdit;
    document.body.append(el);
    await el.updateComplete;
    return el;
  }
  it("shows Edit Home at the end", async () => {
    const el = await mounted(true);
    const row = el.shadowRoot!.querySelector<HTMLElement>("[data-edit-home]")!;
    expect(row).not.toBeNull();
    expect(el.shadowRoot!.lastElementChild!.contains(row)).toBe(true);
    let n = 0;
    el.addEventListener("edit-home", () => n++);
    row.shadowRoot!.querySelector("button")!.click();
    expect(n).toBe(1);
  });
  it("no Edit Home when not editable", async () => {
    expect((await mounted(false)).shadowRoot!.querySelector("[data-edit-home]")).toBeNull();
  });
  it("no Edit Home for a viewer who cannot edit", async () => {
    expect((await mounted(true, false)).shadowRoot!.querySelector("[data-edit-home]")).toBeNull();
  });
});

describe("tile group button", () => {
  async function tiles(toggleGroup: (id: string) => Promise<void>) {
    const s = multiHousehold();
    const el = document.createElement("re-home") as HomeView;
    el.state = s; el.group = s.groups.g2!;
    el.actions = { toggleGroup } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, r: el.shadowRoot! };
  }
  it("shows Add on a speaker outside the group and none on a group of one", async () => {
    const { r } = await tiles(async () => {});
    expect(r.querySelector('[aria-label="Add Study to group"]')).not.toBeNull();
    expect(r.querySelector('[aria-label="Remove Kitchen from group"]')).toBeNull();
    expect(r.querySelector('[aria-label="Add Kitchen to group"]')).toBeNull();
  });
  it("calls toggleGroup and is disabled until the request settles", async () => {
    let done!: () => void;
    const calls: string[] = [];
    const { el, r } = await tiles((id) => { calls.push(id); return new Promise<void>((res) => { done = res; }); });
    const btn = () => r.querySelector<HTMLButtonElement>('[aria-label="Add Study to group"]')!;
    btn().click(); await el.updateComplete;
    expect(btn().disabled).toBe(true);
    btn().click();
    expect(calls).toEqual(["r3"]);
    done(); await new Promise((res) => setTimeout(res)); await el.updateComplete;
    expect(btn().disabled).toBe(false);
  });
});
