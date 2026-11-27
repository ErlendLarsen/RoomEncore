import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/eq-sheet";
import type { EqSheet } from "../src/views/eq-sheet";
import { household } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-eq-sheet>", () => {
  async function panel(eqSupported = true, extra: Record<string, number | null> = {}) {
    const s = household();
    const g = s.groups.LR!;
    const rooms = g.member_ids.map((id) => ({ ...s.rooms[id]!, eq_supported: eqSupported, ...extra }));
    const setRoomEq = vi.fn();
    const el = document.createElement("re-eq-sheet") as EqSheet;
    el.open = true; el.rooms = rooms; el.actions = { setRoomEq } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, rooms, setRoomEq };
  }
  type Controls = HTMLElement & { updateComplete: Promise<unknown> };
  const controls = async (el: EqSheet, i = 0) => {
    const c = el.shadowRoot!.querySelectorAll<Controls>("re-eq-controls")[i]!;
    await c.updateComplete;
    return c.shadowRoot!;
  };

  it("names the Reset button after the room", async () => {
    const { el, rooms } = await panel();
    const name = rooms[0]!.name;
    expect(el.shadowRoot!.querySelector("[data-eq-reset]")!.getAttribute("aria-label")).toBe(`Reset EQ for ${name}`);
  });

  it("shows no controls when no room has EQ", async () => {
    const { el } = await panel(false);
    expect(el.shadowRoot!.querySelector("re-eq-controls")).toBeNull();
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

  it("skips rooms without EQ", async () => {
    const s = household();
    const rooms = [{ ...s.rooms.LR!, eq_supported: true }, { ...s.rooms.K!, eq_supported: false }];
    const el = document.createElement("re-eq-sheet") as EqSheet;
    el.open = true; el.rooms = rooms;
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("re-eq-controls").length).toBe(1);
  });

  it("shows room names only when several rooms have EQ", async () => {
    const { el } = await panel();
    expect(el.shadowRoot!.querySelectorAll("h3").length).toBe(2);
    const one = document.createElement("re-eq-sheet") as EqSheet;
    one.open = true; one.rooms = [{ ...household().rooms.LR!, eq_supported: true }];
    document.body.append(one);
    await one.updateComplete;
    expect(one.shadowRoot!.querySelector("h3")).toBeNull();
  });

  it("Close fires close", async () => {
    const { el } = await panel();
    const on = vi.fn();
    el.addEventListener("close", on);
    el.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
    expect(on).toHaveBeenCalledTimes(1);
  });
});
