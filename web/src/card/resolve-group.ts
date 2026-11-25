import type { Group, HouseholdState } from "@roomencore/client";
import type { HassLike } from "./ha-transport";

export interface CardConfig { type?: string; entity?: string; room?: string; entry_id?: string; [k: string]: unknown }
export interface Resolved { group: Group | null; label: string | null }

/** The RoomEncore room id behind a media_player entity (its registry unique_id), asked once per entity.
 *  A failure or another platform caches `null`. */
export async function lookupRoomId(hass: HassLike, entity: string, cache: Map<string, string | null>): Promise<string | null> {
  if (cache.has(entity)) return cache.get(entity)!;
  let id: string | null = null;
  try {
    const e = await hass.callWS<{ platform?: string; unique_id?: string }>({ type: "config/entity_registry/get", entity_id: entity });
    if (e.platform === "roomencore" && e.unique_id) id = e.unique_id;
  } catch { /* fall back to the friendly name */ }
  return id;
}

const byName = (state: HouseholdState, name: string) => {
  const n = name.trim().toLowerCase();
  return Object.values(state.rooms).find((r) => r.name.toLowerCase() === n);
};
const groupOf = (state: HouseholdState, roomId: string | undefined) => {
  const room = roomId ? state.rooms[roomId] : undefined;
  return (room && state.groups[room.group_id]) || null;
};

/** The group a card shows, from state alone (synchronous). `roomId` is the entity's looked-up room id, if any.
 *  Never reads the app's selected group. `group: null` with a label means "not found". */
export function pickGroup(state: HouseholdState, hass: HassLike | null, cfg: CardConfig, roomId: string | null = null): Resolved {
  if (cfg.entity) {
    const label = hass?.states?.[cfg.entity]?.attributes.friendly_name ?? cfg.entity;
    const byId = roomId ? groupOf(state, roomId) : null;
    if (byId) return { group: byId, label };
    const friendly = hass?.states?.[cfg.entity]?.attributes.friendly_name;
    return { group: friendly ? groupOf(state, byName(state, friendly)?.id) : null, label };
  }
  if (cfg.room) return { group: groupOf(state, byName(state, cfg.room)?.id), label: cfg.room };
  const groups = Object.values(state.groups).sort((a, b) =>
    Number(b.playback === "playing") - Number(a.playback === "playing") || a.name.localeCompare(b.name));
  return { group: groups[0] ?? null, label: null };
}

/** Async convenience: look the entity up (cached), then pick. */
export async function resolveGroup(state: HouseholdState, hass: HassLike, cfg: CardConfig, cache: Map<string, string | null>): Promise<Resolved> {
  const id = cfg.entity ? await lookupRoomId(hass, cfg.entity, cache) : null;
  if (cfg.entity) cache.set(cfg.entity, id);
  return pickGroup(state, hass, cfg, id);
}
