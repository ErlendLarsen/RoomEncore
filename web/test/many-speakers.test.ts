import { afterEach, describe, expect, it, vi } from "vitest";
import type { HouseholdState, Speaker } from "@roomencore/client";
import "../src/views/house-home";
import "../src/views/home-view";
import "../src/views/speaker-switcher";
import "../src/views/group-sheet";
import "../src/views/scene-editor";
import "../src/views/system-view";
import { summary } from "../src/automation-form";
import { group, household } from "./fixtures";

afterEach(() => { window.dispatchEvent(new Event("pointerup")); document.body.innerHTML = ""; });

/** Living Room + Kitchen (shown group), plus Attic and Office alone; Office is playing. */
function four(): HouseholdState {
  const s = household();
  const solo = (id: string, name: string, playback: "playing" | "stopped") => {
    s.speakers[id] = { ...s.speakers.K!, id, name, group_id: id };
    s.groups[id] = group({ id, coordinator_id: id, member_ids: [id], name, playback, track: null });
  };
  solo("A", "Attic", "stopped");
  solo("O", "Office", "playing");
  return s;
}
function one(): HouseholdState {
  const s = household(group({ member_ids: ["LR"], name: "Living Room" }));
  delete s.speakers.K;
  return s;
}
async function mount<T extends HTMLElement>(tag: string, props: object) {
  const el = Object.assign(document.createElement(tag), props) as unknown as T & { updateComplete: Promise<unknown> };
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const texts = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll(sel)].map((n) => n.textContent!.trim());
const ORDER = ["Kitchen", "Living Room", "Office", "Attic"];

describe("many speakers", () => {
  it.each([["re-house-home", ".spk .who b"], ["re-home", ".tile .name > span:first-child"]])(
    "%s lists the shown group, then playing speakers, then the rest", async (tag, sel) => {
      const s = four();
      const el = await mount(tag, { state: s, group: s.groups.LR });
      expect(texts(el, sel)).toEqual(ORDER);
    });

  it.each([["re-house-home", ".spk .who b"], ["re-home", ".tile .name > span:first-child"]])(
    "%s keeps the order while a pointer is down", async (tag, sel) => {
      const s = four();
      const el = await mount<HTMLElement & { state: HouseholdState }>(tag, { state: s, group: s.groups.LR });
      window.dispatchEvent(new Event("pointerdown"));
      const next = four();
      next.groups.A!.playback = "playing";
      next.groups.O!.playback = "stopped";
      el.state = next;
      await el.updateComplete;
      expect(texts(el, sel)).toEqual(ORDER);
      window.dispatchEvent(new Event("pointerup"));
      el.state = { ...next };
      await el.updateComplete;
      expect(texts(el, sel)).toEqual(["Kitchen", "Living Room", "Attic", "Office"]);
    });

  it("House mode puts All above the speaker rows, which scroll on their own", async () => {
    const s = four();
    const el = await mount("re-house-home", { state: s, group: s.groups.LR });
    const panel = el.shadowRoot!.querySelector("[aria-label=Speakers]")!;
    expect([...panel.children].map((c) => c.className)).toEqual(["", "all", "rows"]);
    expect((el.constructor as unknown as { styles: { cssText: string }[] }).styles.map((c) => c.cssText).join(""))
      .toMatch(/\.rows \{[^}]*max-height[^}]*overflow-y: auto/);
  });

  it("one speaker: no link button and no Group speakers", async () => {
    const s = one();
    const house = await mount("re-house-home", { state: s, group: s.groups.LR });
    expect(house.shadowRoot!.querySelector("button.lk")).toBeNull();
    const sw = await mount("re-speaker-switcher", { groups: Object.values(s.groups) });
    expect(sw.shadowRoot!.querySelector(".grp")).toBeNull();
    const sys = await mount("re-system", { state: s });
    expect(sys.shadowRoot!.querySelector("[data-sheet=group]")).toBeNull();
  });

  it("group sheet: Select all ticks every available speaker when there are more than three", async () => {
    const s = four();
    s.speakers.A!.available = false;
    const regroup = vi.fn();
    const el = await mount("re-group-sheet", { state: s, group: s.groups.LR, actions: { regroup }, open: true });
    el.shadowRoot!.querySelector<HTMLButtonElement>("[data-all]")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>(".done")!.click();
    expect(regroup).toHaveBeenCalledWith({ kind: "regroup", coordinatorId: "LR", memberIds: ["K", "O"] });
  });

  it("scene editor: Select all ticks every speaker, keeping set volumes", async () => {
    const speakers: Speaker[] = Object.values(four().speakers);
    const api = { favorites: async () => [], playlists: async () => [] };
    const el = await mount("re-scene-editor", { speakers, api });
    Object.assign(el, { open: true });
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>("[data-all]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("input[type=checkbox]:checked")).toHaveLength(4);
  });

  it("no Select all with three speakers or fewer", async () => {
    const s = household();
    const sheet = await mount("re-group-sheet", { state: s, group: s.groups.LR, open: true });
    const ed = await mount("re-scene-editor", { speakers: Object.values(s.speakers) });
    for (const el of [sheet, ed]) expect(el.shadowRoot!.querySelector("[data-all]")).toBeNull();
  });

  it("automation summaries count more than two named speakers", () => {
    const list = Object.values(four().speakers);
    const run = (speakers: string[]) => summary({ triggers: [{ type: "manual" }], actions: [{ type: "pause", speakers }] } as never, list, []);
    expect(run(["A", "O"])).toBe("run by hand → pause Attic + Office");
    expect(run(["A", "O", "K"])).toBe("run by hand → pause 3 speakers");
  });
});

describe("numbered rooms", () => {
  it("sorts Room 2 before Room 10", async () => {
    const s = four();
    s.speakers.A!.name = "Room 10"; s.speakers.O!.name = "Room 2";
    s.groups.O!.playback = "stopped";
    const el = await mount("re-house-home", { state: s, group: s.groups.LR });
    expect(texts(el, ".spk .who b")).toEqual(["Kitchen", "Living Room", "Room 2", "Room 10"]);
  });
});
