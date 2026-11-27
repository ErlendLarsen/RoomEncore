import { describe, expect, it } from "vitest";
import { playerMenuItems } from "../src/player-menu";
import { group, household } from "./fixtures";

const rooms = (eq = true) => Object.values(household().rooms).map((r) => ({ ...r, eq_supported: eq }));
const ids = (...a: Parameters<typeof playerMenuItems>) => playerMenuItems(...a).map((i) => i.id);

describe("playerMenuItems", () => {
  it("lists the four rows for a queue track on an EQ speaker", () => {
    expect(ids(group(), rooms(), 0)).toEqual(["crossfade", "sleep", "eq", "playlist"]);
  });

  it("crossfade shows its state", () => {
    const off = playerMenuItems(group(), rooms(), 0)[0]!;
    expect(off).toMatchObject({ id: "crossfade", checked: false, value: "Off" });
    const on = playerMenuItems(group({ crossfade: true }), rooms(), 0)[0]!;
    expect(on).toMatchObject({ checked: true, value: "On" });
  });

  it("sleep shows the minutes left", () => {
    const now = 100000;
    const g = group({ sleep_timer_s: 1800, sleep_timer_at: now - 7 * 60 });
    expect(playerMenuItems(g, rooms(), now)[1]).toMatchObject({ id: "sleep", value: "23 min left" });
    expect(playerMenuItems(group(), rooms(), now)[1]).toMatchObject({ id: "sleep", value: "Off" });
  });

  it("no EQ item without a capable room", () => {
    expect(ids(group(), rooms(false), 0)).not.toContain("eq");
  });

  it("no playlist item for a radio stream", () => {
    const radio = group({ track: { ...group().track!, uri: "x-sonosapi-stream:s1" } });
    expect(ids(radio, rooms(), 0)).not.toContain("playlist");
    expect(ids(group({ queue_position: null }), rooms(), 0)).not.toContain("playlist");
  });

  it("nothing without a group", () => {
    expect(playerMenuItems(null, [], 0)).toEqual([]);
  });

  it("never offers the hidden items", () => {
    const radio = group({ track: { ...group().track!, uri: "x-sonosapi-stream:s1" } });
    for (const g of [group(), radio, group({ crossfade: true })])
      for (const i of playerMenuItems(g, rooms(), 0)) expect(i.label).not.toMatch(/TV|Autoplay|Radio|artist|album/i);
  });
});
