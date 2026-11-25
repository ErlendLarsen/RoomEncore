import { describe, expect, it } from "vitest";
import type { Room, Scene } from "@roomencore/client";
import { TEMPLATES } from "../src/automation-templates";

const ALLOWED: Record<string, string[]> = {
  time: ["at", "weekdays"], sun: ["event", "offset_min"], source: ["room", "kind"],
  playback: ["room", "state", "for_min"], volume_above: ["room", "level"],
  time_window: ["from", "to"],
  play_source: ["rooms", "source"], play_scene: ["scene_id"], set_volume: ["rooms", "volume"],
  pause: ["rooms"], ungroup: ["rooms"], restore_grouping: [],
};
const room = (id: string) => ({ id, name: id }) as Room;
const ctx = { rooms: [room("r1"), room("r2")], scenes: [{ id: "s1", name: "Morning" } as Scene] };
const empty = { rooms: [], scenes: [] };
const get = (id: string, c = ctx) => TEMPLATES.find((t) => t.id === id)!.build(c);

describe("TEMPLATES", () => {
  it("has six with unique ids", () => {
    expect(TEMPLATES).toHaveLength(6);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(6);
  });

  it("builds named drafts with a trigger and an action", () => {
    for (const t of TEMPLATES) {
      const d = t.build(ctx);
      expect(d.name).toBeTruthy();
      expect(d.triggers.length).toBeGreaterThan(0);
      expect(d.actions.length).toBeGreaterThan(0);
    }
  });

  it("only uses known types and fields", () => {
    for (const t of TEMPLATES) {
      for (const c of [ctx, empty]) {
        const d = t.build(c);
        for (const s of [...d.triggers, ...d.conditions, ...d.actions]) {
          expect(ALLOWED[s.type], `${t.id}: ${s.type}`).toBeDefined();
          for (const k of Object.keys(s)) if (k !== "type") expect(ALLOWED[s.type], `${t.id}.${s.type}.${k}`).toContain(k);
        }
      }
    }
  });

  it("fills rooms and scene from the first ones", () => {
    expect(get("wake-up").actions).toEqual([
      { type: "set_volume", rooms: ["r1"], volume: 20 },
      { type: "play_source", rooms: ["r1"], source: null }]);
    expect(get("wake-up").triggers).toEqual([{ type: "time", at: "07:00", weekdays: [0, 1, 2, 3, 4] }]);
    expect(get("sunset-music").triggers).toEqual([{ type: "sun", event: "sunset" }]);
    expect(get("sunset-music").actions).toEqual([{ type: "play_scene", scene_id: "s1" }]);
    expect(get("tv-on").triggers).toEqual([{ type: "source", room: "r1", kind: "tv" }]);
    expect(get("tv-on").actions).toEqual([{ type: "ungroup", rooms: [] }]);
    expect(get("tv-off").triggers).toEqual([{ type: "playback", room: "r1", state: "stopped", for_min: 1 }]);
    expect(get("tv-off").actions).toEqual([{ type: "restore_grouping" }]);
    const q = get("quiet-hours");
    expect(q.triggers).toEqual([{ type: "volume_above", room: "r1", level: 40 }]);
    expect(q.conditions).toEqual([{ type: "time_window", from: "22:00", to: "07:00" }]);
    expect(q.actions).toEqual([{ type: "set_volume", rooms: ["r1"], volume: 25 }]);
    expect(get("bedtime").triggers).toEqual([{ type: "time", at: "23:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }]);
    expect(get("bedtime").actions).toEqual([{ type: "pause", rooms: [] }]);
  });

  it("copes with an empty house", () => {
    expect(get("wake-up", empty).actions[1]).toEqual({ type: "play_source", rooms: [], source: null });
    expect(get("sunset-music", empty).actions[0]).toEqual({ type: "play_scene", scene_id: "" });
    expect(get("tv-on", empty).triggers[0]?.room).toBe("");
  });
});
