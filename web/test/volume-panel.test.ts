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
    expect(vols[0]!.getAttribute("label")).toBe(`Volume for ${g.name}`);
    vols[0]!.dispatchEvent(new CustomEvent("volume", { detail: 31 }));
    expect(setGroupVolume).toHaveBeenCalledWith(g.id, 31);
    expect(vols[1]!.getAttribute("label")).toBe(`Volume for ${rooms[0]!.name}`);
    vols[1]!.dispatchEvent(new CustomEvent("volume", { detail: 12 }));
    expect(setRoomVolume).toHaveBeenCalledWith(rooms[0]!.id, 12);
  });
});
