import type { Group, HouseholdState } from "@roomencore/client";

export type GroupRequest = { kind: "regroup"; coordinatorId: string; memberIds: string[] };

/**
 * What to send when the group sheet's ticks are applied, or null when nothing changes.
 * The coordinator stays if still ticked, else a ticked speaker that is playing, else the first ticked speaker.
 */
export function groupRequest(selected: Group, ticked: string[], s: HouseholdState): GroupRequest | null {
  if (!ticked.length) return null;
  const same = ticked.length === selected.member_ids.length && ticked.every((id) => selected.member_ids.includes(id));
  if (same) return null;
  const playing = (id: string) => s.groups[s.speakers[id]?.group_id ?? ""]?.playback === "playing";
  const coordinatorId = ticked.includes(selected.coordinator_id)
    ? selected.coordinator_id
    : ticked.find(playing) ?? ticked[0]!;
  return { kind: "regroup", coordinatorId, memberIds: ticked.filter((id) => id !== coordinatorId) };
}

const nameFor = (s: HouseholdState, coordinatorId: string, count: number) => {
  const name = s.speakers[coordinatorId]?.name ?? coordinatorId;
  return count > 1 ? `${name} + ${count - 1}` : name; // same rule as the server's group_name
};

/** Optimistic version of the regroup: the server's next state replaces it. */
export const regroupPatch = (coordinatorId: string, memberIds: string[]) => (s: HouseholdState): HouseholdState => {
  const members = [coordinatorId, ...memberIds];
  const groups = { ...s.groups };
  const speakers = { ...s.speakers };
  const old = groups[speakers[coordinatorId]?.group_id ?? ""];
  const base = groups[coordinatorId] ?? old;
  if (!base) return s;
  // Speakers leaving any affected group stand alone, silent until the server says otherwise.
  const affected = new Set(members.map((id) => speakers[id]?.group_id));
  for (const gid of affected) {
    const g = gid ? groups[gid] : undefined;
    if (!g) continue;
    delete groups[g.id];
    for (const id of g.member_ids) {
      if (members.includes(id) || !speakers[id]) continue;
      speakers[id] = { ...speakers[id]!, group_id: id };
      groups[id] = { ...g, id, coordinator_id: id, member_ids: [id], name: speakers[id]!.name,
        playback: "stopped", track: null, position_s: null, position_at: null, queue_position: null };
    }
  }
  for (const id of members) if (speakers[id]) speakers[id] = { ...speakers[id]!, group_id: coordinatorId };
  groups[coordinatorId] = { ...base, id: coordinatorId, coordinator_id: coordinatorId, member_ids: members,
    name: nameFor(s, coordinatorId, members.length) };
  return { ...s, speakers, groups };
};

export type TileGroupAction =
  | { kind: "link"; leadId: string; memberIds: string[] }
  | { kind: "unlink"; speakerId: string; keepId: string };

/**
 * The one-tap group button on a speaker tile: link the speaker into the selected group,
 * or unlink it from there. Null when nothing applies (no selection, offline, group of one).
 * The selected group's lead stays lead on link; `keepId` is a remaining member to select after an unlink.
 */
export function tileGroupAction(selected: Group | null, speakerId: string, s: HouseholdState): TileGroupAction | null {
  const speaker = s.speakers[speakerId];
  if (!selected || !speaker || !speaker.available) return null;
  if (!selected.member_ids.includes(speakerId)) {
    const memberIds = [...selected.member_ids.filter((id) => id !== selected.coordinator_id), speakerId];
    return { kind: "link", leadId: selected.coordinator_id, memberIds };
  }
  const keepId = selected.member_ids.find((id) => id !== speakerId);
  return keepId ? { kind: "unlink", speakerId, keepId } : null;
}
