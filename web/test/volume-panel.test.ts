import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/volume-panel";
import type { VolumePanel } from "../src/views/volume-panel";
import { household } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-volume-panel>", () => {
  it("uses re-volume for the group and each speaker", async () => {
    const s = household();
    const g = s.groups.LR!;
    const speakers = g.member_ids.map((id) => s.speakers[id]!);
    const setGroupVolume = vi.fn(), setSpeakerVolume = vi.fn();
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.speakers = speakers; el.actions = { setGroupVolume, setSpeakerVolume } as never;
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("input[type=range]")).toBeNull();
    const vols = [...root.querySelectorAll("re-volume")];
    expect(vols.length).toBe(speakers.length + 1);
    expect(vols[0]!.getAttribute("label")).toBe(`Group volume for ${g.name}`);
    vols[0]!.dispatchEvent(new CustomEvent("volume", { detail: 31 }));
    expect(setGroupVolume).toHaveBeenCalledWith(g.id, 31);
    expect(vols[1]!.getAttribute("label")).toBe(`Volume for ${speakers[0]!.name}`);
    vols[1]!.dispatchEvent(new CustomEvent("volume", { detail: 12 }));
    expect(setSpeakerVolume).toHaveBeenCalledWith(speakers[0]!.id, 12);
  });

  it("group volume slider has a label", async () => {
    const s = household();
    const g = s.groups.LR!;
    const speakers = g.member_ids.map((id) => s.speakers[id]!);
    expect(speakers.length).toBeGreaterThan(1);
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.speakers = speakers;
    document.body.append(el);
    await el.updateComplete;
    const vols = [...el.shadowRoot!.querySelectorAll("re-volume")];
    expect(vols[0]!.getAttribute("label")).toMatch(/^Group volume/);
    expect(vols[0]!.closest(".row")!.textContent).toContain("Group");
    speakers.forEach((r, i) => expect(vols[i + 1]!.closest(".row")!.textContent).toContain(r.name));
  });

  it("volume numbers use tabular body figures", async () => {
    const s = household();
    const g = s.groups.LR!;
    const el = document.createElement("re-volume-panel") as VolumePanel;
    el.group = g; el.speakers = g.member_ids.map((id) => s.speakers[id]!);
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
    el.group = g; el.speakers = g.member_ids.map((id) => ({ ...st.speakers[id]!, eq_supported: true }));
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-eq-toggle]")).toBeNull();
    expect(el.shadowRoot!.querySelector("re-eq-controls")).toBeNull();
  });

  it("show splits the group slider from the speaker sliders", async () => {
    const s = household();
    const g = s.groups.LR!;
    const speakers = g.member_ids.map((id) => s.speakers[id]!);
    const labels = async (show: "group" | "speakers") => {
      const el = document.createElement("re-volume-panel") as VolumePanel;
      el.group = g; el.speakers = speakers; el.show = show;
      document.body.append(el);
      await el.updateComplete;
      return [...el.shadowRoot!.querySelectorAll("re-volume")].map((v) => v.getAttribute("label"));
    };
    expect(await labels("group")).toEqual([`Group volume for ${g.name}`]);
    expect(await labels("speakers")).toEqual(speakers.map((r) => `Volume for ${r.name}`));
  });
});
