import type { Group, Speaker } from "@roomencore/client";
import { sleepLeftMin } from "./progress";
import { isQueueUri } from "./queue-uri";

export type PlayerMenuId = "crossfade" | "sleep" | "eq" | "playlist" | "album" | "artist" | "radio";
export interface PlayerMenuItem { id: PlayerMenuId; label: string; value?: string; checked?: boolean }

/** Rows of the player's "…" menu. Only what the API can serve now; the rest is hidden, not greyed out.
 *  `songRef`: the Spotify song the menu was opened on, or null when it gets no song rows. */
export function playerMenuItems(group: Group | null, speakers: Speaker[], nowSec: number, songRef: string | null = null): PlayerMenuItem[] {
  if (!group) return [];
  const left = sleepLeftMin(group, nowSec);
  const items: PlayerMenuItem[] = [
    { id: "crossfade", label: "Crossfade", checked: group.crossfade, value: group.crossfade ? "On" : "Off" },
    { id: "sleep", label: "Sleep timer", value: left === null ? "Off" : `${left} min left` },
  ];
  if (speakers.some((r) => r.eq_supported)) items.push({ id: "eq", label: "EQ" });
  if (group.queue_position != null && isQueueUri(group.track?.uri)) items.push({ id: "playlist", label: "Add to playlist" });
  if (songRef) items.push({ id: "album", label: "View album" }, { id: "artist", label: "View artist" }, { id: "radio", label: "Start Radio" });
  return items;
}
