import { ApiError, type ApiClient, HomeLayout, MusicItem, MusicProvider } from "@roomencore/client";

export type Pins = Record<string, MusicItem[]>;
export type PinChoice = "pin_radio" | "unpin_radio" | "pin" | "unpin";

export const RADIO = "radio";
/** The most the server takes in one list. */
const MAX = 50;
/** Mirrors the server: Sonos has favourites of its own, so no pinned list. */
const NO_LIST = "sonos";

/** The list behind a Home `pins` section. */
export const pinList = (sectionProvider: string) => sectionProvider === "roomencore" ? RADIO : sectionProvider;

/** True when a custom Home layout leaves out the section that shows this list (the default layout shows every list that has items). */
export const hiddenOnHome = (layout: Pick<HomeLayout, "custom" | "sections">, list: string) =>
  layout.custom && !layout.sections.some((s) => s.kind === "pins" && pinList(s.provider) === list);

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

export class ListFull extends Error {
  constructor() { super(`That list is full (${MAX}). Remove something first.`); }
}

type Api = Pick<ApiClient, "pinItem" | "unpinItem">;

/** The server adds or removes just this item on the list as it is now, so another device's change isn't undone. */
export async function setPinned(api: Api, list: string, item: MusicItem, on: boolean): Promise<Pins> {
  try {
    return (await (on ? api.pinItem(list, item) : api.unpinItem(list, item.ref))).lists;
  } catch (e) {
    if (on && e instanceof ApiError && e.status === 400 && /full/.test(e.message)) throw new ListFull();
    throw e;
  }
}
