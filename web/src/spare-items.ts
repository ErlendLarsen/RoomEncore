import type { MediaItem } from "@roomencore/client";
import type { Side } from "./appearance";

/** The side column's list: Sonos favourites you can queue, or the stations (not queueable). No stations: favourites. */
export function spareItems(all: MediaItem[], side: Side): { side: Side; title: string; items: MediaItem[] } {
  if (side === "radio") {
    const items = all.filter((i) => !i.queueable);
    if (items.length) return { side, title: "Radio", items };
  }
  return { side: "favourites", title: "Favourites", items: all.filter((i) => i.queueable) };
}
