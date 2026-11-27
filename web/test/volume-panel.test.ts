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

  it("has no EQ disclosure", async () => {
    const st = household();
    const g = st.groups.LR!;
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.rooms = g.member_ids.map((id) => ({ ...st.rooms[id]!, eq_supported: true }));
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-eq-toggle]")).toBeNull();
    expect(el.shadowRoot!.querySelector("re-eq-controls")).toBeNull();
  });
});
