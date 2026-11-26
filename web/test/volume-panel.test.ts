import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/volume-panel";
import type { VolumePanel } from "../src/views/volume-panel";
import { household } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-volume-panel>", () => {
  it("uses re-volume for the group and each room", async () => {
    const s = household();
    const g = s.groups.LR!;
    const rooms = g.member_ids.map((id) => s.rooms[id]!);
    const setGroupVolume = vi.fn(), setRoomVolume = vi.fn();
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.rooms = rooms; el.actions = { setGroupVolume, setRoomVolume } as never;
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("input[type=range]")).toBeNull();
    const vols = [...root.querySelectorAll("re-volume")];
    expect(vols.length).toBe(rooms.length + 1);
    expect(vols[0]!.getAttribute("label")).toBe(`Group volume for ${g.name}`);
    vols[0]!.dispatchEvent(new CustomEvent("volume", { detail: 31 }));
    expect(setGroupVolume).toHaveBeenCalledWith(g.id, 31);
    expect(vols[1]!.getAttribute("label")).toBe(`Volume for ${rooms[0]!.name}`);
    vols[1]!.dispatchEvent(new CustomEvent("volume", { detail: 12 }));
    expect(setRoomVolume).toHaveBeenCalledWith(rooms[0]!.id, 12);
  });

  it("group volume slider has a label", async () => {
    const s = household();
    const g = s.groups.LR!;
    const rooms = g.member_ids.map((id) => s.rooms[id]!);
    expect(rooms.length).toBeGreaterThan(1);
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.rooms = rooms;
    document.body.append(el);
    await el.updateComplete;
    const vols = [...el.shadowRoot!.querySelectorAll("re-volume")];
    expect(vols[0]!.getAttribute("label")).toMatch(/^Group volume/);
    expect(vols[0]!.closest(".row")!.textContent).toContain("Group");
    rooms.forEach((r, i) => expect(vols[i + 1]!.closest(".row")!.textContent).toContain(r.name));
  });

  it("volume numbers use tabular body figures", async () => {
    const s = household();
    const g = s.groups.LR!;
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.rooms = g.member_ids.map((id) => s.rooms[id]!);
    document.body.append(el);
    await el.updateComplete;
    const nums = [...el.shadowRoot!.querySelectorAll(".n")];
    expect(nums.length).toBeGreaterThan(0);
    nums.forEach((n) => { expect(n.classList.contains("num")).toBe(true); expect(n.classList.contains("mono")).toBe(false); });
  });

  async function panel(eqSupported = true, extra: Record<string, number | null> = {}) {
    const s = household();
    const g = s.groups.LR!;
    const rooms = g.member_ids.map((id) => ({ ...s.rooms[id]!, eq_supported: eqSupported, ...extra }));
    const setRoomEq = vi.fn();
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.rooms = rooms; el.actions = { setRoomEq } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, rooms, setRoomEq };
  }
  type Controls = HTMLElement & { updateComplete: Promise<unknown> };
  const controls = async (el: VolumePanel, i = 0) => {
    const c = el.shadowRoot!.querySelectorAll<Controls>("re-eq-controls")[i]!;
    await c.updateComplete;
    return c.shadowRoot!;
  };

  it("names the EQ summary and Reset button after the room", async () => {
    const { el, rooms } = await panel();
    const name = rooms[0]!.name;
    expect(el.shadowRoot!.querySelector("[data-eq-toggle]")!.getAttribute("aria-label")).toBe(`EQ for ${name}`);
    expect(el.shadowRoot!.querySelector("[data-eq-reset]")!.getAttribute("aria-label")).toBe(`Reset EQ for ${name}`);
  });

  it("hides the EQ disclosure when the room has no EQ", async () => {
    const { el } = await panel(false);
    expect(el.shadowRoot!.querySelector("[data-eq-toggle]")).toBeNull();
    expect(el.shadowRoot!.querySelector("re-eq-controls")).toBeNull();
  });

  it("shows an EQ disclosure per room that supports it", async () => {
    const { el } = await panel();
    expect(el.shadowRoot!.querySelectorAll("[data-eq-toggle]").length).toBe(2);
    expect(el.shadowRoot!.querySelector("[data-eq-toggle]")!.textContent).toContain("EQ");
  });

  it("sends a bass change on release, not while dragging", async () => {
    const { el, rooms, setRoomEq } = await panel();
    const bass = (await controls(el)).querySelector<HTMLInputElement>("[data-eq=bass]")!;
    bass.value = "4"; bass.dispatchEvent(new Event("input"));
    expect(setRoomEq).not.toHaveBeenCalled();
    bass.dispatchEvent(new Event("change"));
    expect(setRoomEq).toHaveBeenCalledWith(rooms[0]!.id, { bass: 4 });
  });

  it("sends a loudness change", async () => {
    const { el, rooms, setRoomEq } = await panel();
    const l = (await controls(el, 1)).querySelector<HTMLInputElement>("[data-eq=loudness]")!;
    l.checked = false; l.dispatchEvent(new Event("change"));
    expect(setRoomEq).toHaveBeenCalledWith(rooms[1]!.id, { loudness: false });
  });

  it("Reset sets 0, 0 and loudness on in one call", async () => {
    const { el, rooms, setRoomEq } = await panel();
    el.shadowRoot!.querySelector<HTMLElement>("[data-eq-reset]")!.click();
    expect(setRoomEq).toHaveBeenCalledTimes(1);
    expect(setRoomEq).toHaveBeenCalledWith(rooms[0]!.id, { bass: 0, treble: 0, loudness: true });
  });

  it("hides the sub and surround levels when the room has none", async () => {
    const { el } = await panel();
    const c = await controls(el);
    expect(c.querySelector("[data-eq=sub_gain]")).toBeNull();
    expect(c.querySelector("[data-eq=surround_tv]")).toBeNull();
    expect(c.querySelector("[data-eq=surround_music]")).toBeNull();
  });

  it("shows the sub level only when there is a sub", async () => {
    const { el, rooms, setRoomEq } = await panel(true, { sub_gain: 3, surround_tv: null, surround_music: null });
    const c = await controls(el);
    const sub = c.querySelector<HTMLInputElement>("[data-eq=sub_gain]")!;
    expect(sub.min).toBe("-15");
    expect(sub.max).toBe("15");
    expect(sub.value).toBe("3");
    expect(c.querySelector("[data-eq=surround_tv]")).toBeNull();
    sub.value = "-7"; sub.dispatchEvent(new Event("change"));
    expect(setRoomEq).toHaveBeenCalledWith(rooms[0]!.id, { sub_gain: -7 });
  });

  it("shows TV and music surround levels when there are surrounds", async () => {
    const { el, rooms, setRoomEq } = await panel(true, { sub_gain: null, surround_tv: -2, surround_music: 5 });
    const c = await controls(el);
    expect(c.querySelector("[data-eq=sub_gain]")).toBeNull();
    expect(c.querySelector("[data-eq=surround_tv]")!.getAttribute("aria-label")).toBe(`Surround TV for ${rooms[0]!.name}`);
    const music = c.querySelector<HTMLInputElement>("[data-eq=surround_music]")!;
    music.value = "9"; music.dispatchEvent(new Event("change"));
    expect(setRoomEq).toHaveBeenCalledWith(rooms[0]!.id, { surround_music: 9 });
  });

  it("Reset also zeroes the sub and surround levels the room has", async () => {
    const { el, rooms, setRoomEq } = await panel(true, { sub_gain: 4, surround_tv: null, surround_music: null });
    el.shadowRoot!.querySelector<HTMLElement>("[data-eq-reset]")!.click();
    expect(setRoomEq).toHaveBeenCalledWith(rooms[0]!.id, { bass: 0, treble: 0, loudness: true, sub_gain: 0 });
  });
});
