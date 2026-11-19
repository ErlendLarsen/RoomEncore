import { afterEach, describe, expect, it, vi } from "vitest";
import type { HouseholdState } from "@roomencore/client";
import "../src/app-root";
import "../src/views/house-home";
import type { AppRoot } from "../src/app-root";
import type { HouseHome } from "../src/views/house-home";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

/** Living Room + Kitchen play together; Bathroom is alone and quiet. */
function threeRooms(): HouseholdState {
  const s = household();
  const bath = group({ id: "B", coordinator_id: "B", member_ids: ["B"], name: "Bathroom", playback: "stopped", track: null });
  return { ...s, rooms: { ...s.rooms, B: { ...s.rooms.K!, id: "B", name: "Bathroom", group_id: "B", volume: 10 } },
    groups: { ...s.groups, B: bath } };
}

describe("House mode", () => {
  it("shows the stage view and a Playing tab, without the page heading", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.attach(await storeWith(threeRooms()) as never);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("re-house-home")).not.toBeNull();
    expect(root.querySelector("re-home")).toBeNull();
    expect(root.querySelector("h1")).toBeNull();
    expect(root.querySelector("nav button")!.textContent).toContain("Playing");
  });

  it("showRoom selects the group holding that room, also when called before the state arrives", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.house = true;
    document.body.append(el);
    el.showRoom("bathroom");
    const store = await storeWith(threeRooms());
    el.attach(store as never);
    expect(store.selectedGroupId).toBe("B");
    el.showRoom("Kitchen");
    expect(store.selectedGroupId).toBe("LR");
  });

  it("lists every speaker; the link button adds a room to the shown group", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeRooms();
    const regroup = vi.fn();
    el.state = s;
    el.group = s.groups.LR!;
    el.actions = { regroup } as never;
    document.body.append(el);
    await el.updateComplete;
    const rows = [...el.shadowRoot!.querySelectorAll(".spk")];
    expect(rows.map((r) => r.querySelector("b")!.textContent)).toEqual(["Bathroom", "Kitchen", "Living Room"]);
    expect(el.shadowRoot!.querySelector("h3")!.textContent).toContain("2 of 3 playing");
    (rows[0]!.querySelector("button.lk") as HTMLButtonElement).click();
    expect(regroup).toHaveBeenCalledWith({ kind: "regroup", coordinatorId: "LR", memberIds: ["K", "B"] });
  });

  it("speaker and All volumes use re-volume and call the actions", async () => {
    const el = document.createElement("re-house-home") as HouseHome;
    const s = threeRooms();
    const setRoomVolume = vi.fn(), setGroupVolume = vi.fn();
    el.state = s;
    el.group = s.groups.LR!;
    el.actions = { setRoomVolume, setGroupVolume } as never;
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("input[type=range]")).toBeNull();
    const vols = [...root.querySelectorAll("re-volume")];
    const bath = root.querySelector(".spk re-volume") as HTMLElement;
    expect(bath.getAttribute("label")).toBe("Volume for Bathroom");
    bath.dispatchEvent(new CustomEvent("volume", { detail: 42 }));
    expect(setRoomVolume).toHaveBeenCalledWith("B", 42);
    const all = vols[vols.length - 1]!;
    expect(all.getAttribute("label")).toBe(`Volume for ${s.groups.LR!.name}`);
    all.dispatchEvent(new CustomEvent("volume", { detail: 55 }));
    expect(setGroupVolume).toHaveBeenCalledWith("LR", 55);
  });
});
