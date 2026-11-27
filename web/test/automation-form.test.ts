import { describe, expect, it } from "vitest";
import type { Automation, Catalog, Speaker, Scene } from "@roomencore/client";
import { days, defaultConfig, summary } from "../src/automation-form";

const catalog: Catalog = {
  triggers: [
    { type: "time", label: "At a time", needs_location: false, fields: [
      { name: "at", kind: "time", required: true, label: "Time" },
      { name: "weekdays", kind: "weekdays", required: false, label: "Days" }] },
    { type: "source", label: "Source switches", needs_location: false, fields: [
      { name: "speaker", kind: "speaker", required: true, label: "Speaker" },
      { name: "kind", kind: "enum", required: true, label: "Source", options: ["tv", "line_in"] }] },
  ],
  conditions: [],
  actions: [
    { type: "set_volume", label: "Set volume", needs_location: false, fields: [
      { name: "speakers", kind: "speakers", required: true, label: "Speakers" },
      { name: "volume", kind: "number", required: false, label: "Volume", min: 0, max: 100 }] },
    { type: "mute", label: "Mute", needs_location: false, fields: [
      { name: "speakers", kind: "speakers", required: true, label: "Speakers" },
      { name: "muted", kind: "bool", required: true, label: "Muted" }] },
  ],
};

const speaker = (id: string, name: string): Speaker =>
  ({ id, name, model: "One", ip: "", available: true, volume: 10, muted: false, group_id: id, bass: 0, treble: 0, loudness: true, eq_supported: true });
const scene = { id: "s1", name: "Morning" } as Scene;

describe("defaultConfig", () => {
  it("fills required fields only", () => {
    expect(defaultConfig("time", catalog.triggers)).toEqual({ type: "time", at: "07:00" });
    expect(defaultConfig("source", catalog.triggers)).toEqual({ type: "source", speaker: "", kind: "tv" });
    expect(defaultConfig("mute", catalog.actions)).toEqual({ type: "mute", speakers: [], muted: false });
  });
});

describe("days", () => {
  it("names common ranges", () => {
    expect(days([0, 1, 2, 3, 4])).toBe("Mon–Fri");
    expect(days([5, 6])).toBe("weekends");
    expect(days([])).toBe("");
    expect(days([0, 2])).toBe("Mon, Wed");
  });
});

describe("summary", () => {
  it("reads trigger then action", () => {
    const a = { id: "a", name: "Wake", enabled: true, conditions: [],
      triggers: [{ type: "time", at: "07:00", weekdays: [0, 1, 2, 3, 4] }],
      actions: [{ type: "play_scene", scene_id: "s1" }] } as Automation;
    expect(summary(a, [speaker("K", "Kitchen")], [scene])).toBe("07:00 Mon–Fri → play Morning");
  });

  it("names speakers and joins several steps", () => {
    const a = { id: "a", name: "TV", enabled: true, conditions: [],
      triggers: [{ type: "source", speaker: "K", kind: "tv" }, { type: "manual" }],
      actions: [{ type: "set_volume", speakers: ["K"], volume: 20 }, { type: "pause" }] } as Automation;
    expect(summary(a, [speaker("K", "Kitchen")], [])).toBe("Kitchen switches to TV, or run by hand → Kitchen volume 20, pause");
  });

  it("reads ungroup with and without speakers, and restore_grouping", () => {
    const mk = (actions: unknown[]) => ({ id: "a", name: "T", enabled: true, conditions: [],
      triggers: [{ type: "manual" }], actions }) as Automation;
    const rl = [speaker("K", "Kitchen")];
    expect(summary(mk([{ type: "ungroup" }]), rl, [])).toBe("run by hand → ungroup all");
    expect(summary(mk([{ type: "ungroup", speakers: [] }]), rl, [])).toBe("run by hand → ungroup all");
    expect(summary(mk([{ type: "ungroup", speakers: ["K"] }]), rl, [])).toBe("run by hand → ungroup Kitchen");
    expect(summary(mk([{ type: "restore_grouping" }]), rl, [])).toBe("run by hand → restore grouping");
  });
});
