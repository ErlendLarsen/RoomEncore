import type { Group, HouseholdState } from "@roomencore/client";
import type { HassLike } from "./ha-transport";

export interface CardConfig { type?: string; entity?: string; speaker?: string; entry_id?: string; [k: string]: unknown }
export interface Resolved { group: Group | null; label: string | null }

/** The RoomEncore speaker id behind a media_player entity (its registry unique_id), asked once per entity.
 *  The caller stores the result (a failure or another platform gives `null`); this only reads the cache. */
export async function lookupSpeakerId(hass: HassLike, entity: string, cache: Map<string, string | null>): Promise<string | null> {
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
  return Object.values(state.speakers).find((r) => r.name.toLowerCase() === n);
};
const groupOf = (state: HouseholdState, speakerId: string | undefined) => {
  const speaker = speakerId ? state.speakers[speakerId] : undefined;
  return (speaker && state.groups[speaker.group_id]) || null;
};

/** The group a card shows, from state alone (synchronous). `speakerId` is the entity's looked-up speaker id, if any.
 *  Never reads the app's selected group. `group: null` with a label means "not found". */
export function pickGroup(state: HouseholdState, hass: HassLike | null, cfg: CardConfig, speakerId: string | null = null): Resolved {
  if (cfg.entity) {
    const label = hass?.states?.[cfg.entity]?.attributes.friendly_name ?? cfg.entity;
    const byId = speakerId ? groupOf(state, speakerId) : null;
    if (byId) return { group: byId, label };
    const friendly = hass?.states?.[cfg.entity]?.attributes.friendly_name;
    return { group: friendly ? groupOf(state, byName(state, friendly)?.id) : null, label };
  }
  if (cfg.speaker) return { group: groupOf(state, byName(state, cfg.speaker)?.id), label: cfg.speaker };
  const groups = Object.values(state.groups).sort((a, b) =>
    Number(b.playback === "playing") - Number(a.playback === "playing") || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { group: groups[0] ?? null, label: null };
}
