import { describe, expect, it } from "vitest";
import type { HouseholdState } from "@roomencore/client";
import { groupRequest, regroupPatch } from "../src/grouping";
import { group, household } from "./fixtures";

/** LR+K playing together; B (Bathroom) on its own, playing too. */
function house(): HouseholdState {
  const s = household();
  s.speakers.B = { id: "B", name: "Bathroom", model: "One", ip: "10.0.0.3", available: true, volume: 20, muted: false, group_id: "B", bass: 0, treble: 0, loudness: true, eq_supported: true };
  s.groups.B = group({ id: "B", coordinator_id: "B", member_ids: ["B"], name: "Bathroom", playback: "playing" });
  s.groups.LR = group();
  return s;
}

describe("groupRequest", () => {
  it("adding a speaker keeps the coordinator", () => {
    const s = house();
    expect(groupRequest(s.groups.LR!, ["LR", "K", "B"], s)).toEqual({ kind: "regroup", coordinatorId: "LR", memberIds: ["K", "B"] });
  });

  it("unticking the coordinator hands over to a ticked speaker that is playing", () => {
    const s = house();
    s.groups.LR!.playback = "paused";
    expect(groupRequest(s.groups.LR!, ["K", "B"], s)).toEqual({ kind: "regroup", coordinatorId: "B", memberIds: ["K"] });
  });

  it("only the coordinator left ticked → regroup with no members", () => {
    const s = house();
    expect(groupRequest(s.groups.LR!, ["LR"], s)).toEqual({ kind: "regroup", coordinatorId: "LR", memberIds: [] });
  });

  it("nothing ticked → null", () => {
    const s = house();
    expect(groupRequest(s.groups.LR!, [], s)).toBeNull();
  });

  it("unchanged → null, in any order", () => {
    const s = house();
    expect(groupRequest(s.groups.LR!, ["K", "LR"], s)).toBeNull();
  });
});

describe("regroupPatch", () => {
  it("moves speakers into the coordinator's group and leaves dropped speakers on their own", () => {
    const s = regroupPatch("LR", ["B"])(house());
    expect(s.groups.LR!.member_ids).toEqual(["LR", "B"]);
    expect(s.groups.LR!.name).toBe("Living Room + 1");
    expect(s.speakers.B!.group_id).toBe("LR");
    expect(s.groups.B).toBeUndefined();
    expect(s.speakers.K!.group_id).toBe("K");
    expect(s.groups.K!.member_ids).toEqual(["K"]);
    expect(s.groups.K!.track).toBeNull();
  });
});
