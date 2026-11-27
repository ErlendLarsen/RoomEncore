import type { MediaItem } from "@roomencore/client";

/** A Sonos favourite that can't be queued is a station (radio): it plays now or not at all. */
export const isStation = (item: MediaItem): boolean => !item.queueable;

/** Splits favourites into stations and the rest, keeping order. */
export function splitFavourites(items: MediaItem[]): { stations: MediaItem[]; favourites: MediaItem[] } {
  return { stations: items.filter(isStation), favourites: items.filter((i) => !isStation(i)) };
}
