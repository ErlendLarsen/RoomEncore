import type { ApiClient, MusicItem, MusicProvider } from "@roomencore/client";

export type Pins = Record<string, MusicItem[]>;
export type PinChoice = "pin_radio" | "unpin_radio" | "pin" | "unpin";

export const RADIO = "radio";
/** The most the server takes in one list. */
const MAX = 50;
/** Mirrors the server: Sonos has favourites of its own, so no pinned list. */
const NO_LIST = "sonos";

/** The list behind a Home `pins` section. */
export const pinList = (sectionProvider: string) => sectionProvider === "roomencore" ? RADIO : sectionProvider;

/** Stations and folders from any service; episodes and shows only from added services (not a music service's songs). */
function fitsSection(item: MusicItem, p: MusicProvider | undefined): boolean {
  if (!p || p.id === NO_LIST) return false;
  if (item.kind === "station" || item.kind === "shelf") return true;
  return item.kind !== "artist" && p.service_id != null;
}

/** The Add to / Remove from rows an item gets: the Radio list, then its service's section. */
export function pinChoices(item: MusicItem, providers: MusicProvider[], pins: Pins): PinChoice[] {
  const has = (list: string) => !!pins[list]?.some((p) => p.ref === item.ref);
  const out: PinChoice[] = [];
  if (item.kind === "station") out.push(has(RADIO) ? "unpin_radio" : "pin_radio");
  if (has(item.provider)) out.push("unpin");
  else if (fitsSection(item, providers.find((p) => p.id === item.provider))) out.push("pin");
  return out;
}

/** Add or remove on the list as the server has it now, so another device's change isn't undone. */
export async function setPinned(api: Pick<ApiClient, "pins" | "setPins">, list: string, item: MusicItem, on: boolean): Promise<Pins> {
  const current = (await api.pins()).lists[list] ?? [];
  const rest = current.filter((p) => p.ref !== item.ref);
  if (on && rest.length >= MAX) throw new Error("list is full");
  return (await api.setPins(list, on ? [...rest, item] : rest)).lists;
}
