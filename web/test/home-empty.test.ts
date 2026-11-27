import { afterEach, describe, expect, it } from "vitest";
import "../src/views/home-view";
import type { HomeView } from "../src/views/home-view";
import "../src/views/scenes-shelf";
import type { ScenesShelf } from "../src/views/scenes-shelf";
import { group, household } from "./fixtures";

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

describe("room tiles", () => {
  it("shrink to a narrow side pane instead of spilling past it", async () => {
    const { HomeView: H } = await import("../src/views/home-view");
    const text = (H.styles as { cssText: string }[]).map((s) => s.cssText).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("minmax(min(150px, 100%), 1fr)");
    expect(text).toMatch(/\.tile \{[^}]*min-width: 0/);
    expect(text).toContain(":host { display: grid; grid-template-columns: minmax(0, 1fr);");
  });
});
