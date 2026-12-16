import { afterEach, describe, expect, it, vi } from "vitest";
import type { HouseholdState } from "@roomencore/client";
import "../src/app-root";
import "../src/views/house-home";
import type { AppRoot } from "../src/app-root";
import type { HouseHome } from "../src/views/house-home";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

/** Living Room + Kitchen play together; Bathroom is alone and quiet. */
function threeSpeakers(): HouseholdState {
  const s = household();
  const bath = group({ id: "B", coordinator_id: "B", member_ids: ["B"], name: "Bathroom", playback: "stopped", track: null });
  return { ...s, speakers: { ...s.speakers, B: { ...s.speakers.K!, id: "B", name: "Bathroom", group_id: "B", volume: 10 } },
    groups: { ...s.groups, B: bath } };
}

describe("House mode", () => {
  it("shows the stage view and a Playing tab, without the page heading", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.attach(await storeWith(threeSpeakers()) as never);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("re-house-home")).not.toBeNull();
    expect(root.querySelector("re-home")).toBeNull();
    expect(root.querySelector("h1")).toBeNull();
    expect(root.querySelector("nav button")!.textContent).toContain("Playing");
  });

  it("passes house to the sheets so they can hide their scrollbars", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.attach((await storeWith(threeSpeakers())) as never);
    await el.updateComplete;
    for (const tag of ["re-queue", "re-now-playing", "re-speaker-switcher", "re-playlist-sheet", "re-scene-editor"])
      expect(el.shadowRoot!.querySelector(tag)!.hasAttribute("house"), tag).toBe(true);
  });

  it("showSpeaker selects the group holding that speaker, also when called before the state arrives", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.showSpeaker("bathroom");
    const store = await storeWith(threeSpeakers());
    el.attach(store as never);
    expect(store.selectedGroupId).toBe("B");
    el.showSpeaker("Kitchen");
    expect(store.selectedGroupId).toBe("LR");
  });

  it("lists every speaker; the link button adds a speaker to the shown group", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeSpeakers();
    const regroup = vi.fn();
    el.state = s;
    el.group = s.groups.LR!;
    el.actions = { regroup } as never;
    document.body.append(el);
    await el.updateComplete;
    const rows = [...el.shadowRoot!.querySelectorAll(".spk")];
    expect(rows.map((r) => r.querySelector("b")!.textContent)).toEqual(["Bathroom", "Kitchen", "Living Room"]);
    expect(el.shadowRoot!.querySelector("h3")!.textContent).toContain("2 of 3 playing");
    (rows[0]!.querySelector("button.lk") as HTMLButtonElement).click();
    expect(regroup).toHaveBeenCalledWith({ kind: "regroup", coordinatorId: "LR", memberIds: ["K", "B"] });
  });

  it("speaker and All volumes use re-volume and call the actions", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeSpeakers();
    const setSpeakerVolume = vi.fn(), setGroupVolume = vi.fn();
    el.state = s;
    el.group = s.groups.LR!;
    el.actions = { setSpeakerVolume, setGroupVolume } as never;
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("input[type=range]")).toBeNull();
    const vols = [...root.querySelectorAll("re-volume")];
    const bath = root.querySelector(".spk re-volume") as HTMLElement;
    expect(bath.getAttribute("label")).toBe("Volume for Bathroom");
    bath.dispatchEvent(new CustomEvent("volume", { detail: 42 }));
    expect(setSpeakerVolume).toHaveBeenCalledWith("B", 42);
    const all = vols[vols.length - 1]!;
    expect(all.getAttribute("label")).toBe(`Volume for ${s.groups.LR!.name}`);
    all.dispatchEvent(new CustomEvent("volume", { detail: 55 }));
    expect(setGroupVolume).toHaveBeenCalledWith("LR", 55);
  });
});

describe("House stage cover and modes", () => {
  async function stage() {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeSpeakers();
    const calls: string[] = [];
    el.state = s;
    el.group = s.groups.LR!;
    el.actions = { next: (g: string) => calls.push(`next:${g}`), previous: (g: string) => calls.push(`prev:${g}`),
      toggleShuffle: (g: string) => calls.push(`shuffle:${g}`), cycleRepeat: (g: string) => calls.push(`repeat:${g}`) } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, calls, cov: el.shadowRoot!.querySelector<HTMLElement>("[data-cover]")! };
  }
  const swipe = (t: HTMLElement, dx: number) => {
    const ev = (type: string, x: number) => new PointerEvent(type, { clientX: x, clientY: 100, pointerId: 1, bubbles: true });
    t.dispatchEvent(ev("pointerdown", 200));
    t.dispatchEvent(ev("pointermove", 200 + dx));
    t.dispatchEvent(ev("pointerup", 200 + dx));
  };

  it("left swipe on the cover skips, right goes back, a tap does nothing", async () => {
    const { cov, calls } = await stage();
    swipe(cov, -120);
    swipe(cov, 120);
    swipe(cov, 3);
    expect(calls).toEqual(["next:LR", "prev:LR"]);
  });

  it.each(["radio", "podcast"] as const)("does not skip on a %s swipe", async (kind) => {
    const { el, cov, calls } = await stage();
    el.group = { ...el.group!, track: { ...el.group!.track!, kind } };
    await el.updateComplete;
    swipe(cov, -120);
    swipe(cov, 120);
    expect(calls).toEqual([]);
  });

  it("shows Shuffle and Repeat around the transport controls", async () => {
    const { el, calls } = await stage();
    const labels = [...el.shadowRoot!.querySelectorAll(".ctl button")].map((b) => b.getAttribute("aria-label"));
    expect(labels[0]).toBe("Shuffle");
    expect(labels[1]).toBe("Previous");
    expect(labels[3]).toBe("Next");
    expect(labels[4]).toMatch(/^Repeat/);
    const b = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".ctl .mode")];
    expect(b[0]!.getAttribute("aria-pressed")).toBe("false");
    b[0]!.click(); b[1]!.click();
    expect(calls).toEqual(["shuffle:LR", "repeat:LR"]);
  });
});

describe("House header row (decision 117)", () => {
  async function app(house: boolean) {
    const el = document.createElement("re-app") as AppRoot;
    el.house = house;
    document.body.append(el);
    el.attach(await storeWith(threeSpeakers()) as never);
    await el.updateComplete;
    (el.shadowRoot!.querySelectorAll("nav button")[1] as HTMLElement).click();
    await el.updateComplete;
    return el.shadowRoot!;
  }
  const styles = () => {
    const C = customElements.get("re-app") as unknown as { styles: unknown };
    return [C.styles].flat(Infinity).map((s) => (s as { cssText: string }).cssText).join("\n");
  };

  it("puts the tab heading in the header row", async () => {
    const root = await app(true);
    expect(root.querySelector("header h1")!.textContent).toBe("Search");
    expect(root.querySelector("main > h1")).toBeNull();
  });

  it("keeps the heading in main outside house mode", async () => {
    const root = await app(false);
    expect(root.querySelector("main > h1")!.textContent).toBe("Library");
    expect(root.querySelector("header h1")).toBeNull();
  });

  it("wraps the header row instead of overlapping", () => {
    expect(styles()).toMatch(/:host\(\[house\]\) header\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it("uses fluid gutters and heading size in the wide layout (plan Task 2)", () => {
    const wide = styles().split("@container (min-width: 700px)")[1]!;
    const gutter = String.raw`calc\(var\(--sa-l\) \+ clamp\(20px, 4cqi, 48px\)\)`;
    for (const sel of ["header", "main", String.raw`\.push`]) {
      expect(wide).toMatch(new RegExp(String.raw`:host\(\[house\]\) ${sel}\s*\{[^}]*` + gutter));
    }
    expect(wide).toMatch(/:host\(\[house\]\) \.dock\s*\{[^}]*left:\s*calc\(var\(--sa-l\) \+ clamp\(20px, 4cqi, 48px\)\)/);
    expect(styles()).toContain("font-size: clamp(28px, 1.6cqi + 18px, 40px)");
  });

  it("switches layout by the panel's width, not the screen's", () => {
    expect(styles()).not.toContain("@media (min-width: 700px)");
    expect(styles()).toContain("@container (min-width: 700px)");
  });
});

describe("House mode suggestions", () => {
  const shelf = { id: "usual", title: "Usually played now", items: [
    { ref: "fake:album:1", provider: "fake", kind: "album", title: "Blue", subtitle: null, art_url: null, playable: true },
  ] } as never;

  it("shows the music home shelves below the stage, tied to the shown group", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeSpeakers();
    el.state = s;
    el.group = s.groups.LR!;
    el.shelves = [shelf];
    document.body.append(el);
    await el.updateComplete;
    const section = el.shadowRoot!.querySelector("section.suggest")!;
    expect(section.getAttribute("aria-label")).toBe("Suggestions");
    const sh = section.querySelector("re-shelf") as HTMLElement & { shelf: unknown; groupId: string | null };
    expect(sh.shelf).toBe(shelf);
    expect(sh.groupId).toBe("LR");
  });

  it("leaves the section out when there are no shelves", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    el.state = threeSpeakers();
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("section.suggest")).toBeNull();
  });

  it("app-root hands its shelves to the house home", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.attach(await storeWith(threeSpeakers()) as never);
    (el as unknown as { shelves: unknown[] }).shelves = [shelf];
    await el.updateComplete;
    const home = el.shadowRoot!.querySelector("re-house-home") as HouseHome;
    expect(home.shelves).toEqual([shelf]);
  });
});
