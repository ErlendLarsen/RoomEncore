import type { ApiClient, HomeLayout, MusicItem, MusicProvider } from "@roomencore/client";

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

type Api = Pick<ApiClient, "pins" | "setPins">;

/** A save replaces the whole list, so they run one at a time or a quick second one would drop the first. */
let last: Promise<unknown> = Promise.resolve();

/** Add or remove on the list as the server has it now, so another device's change isn't undone. */
export function setPinned(api: Api, list: string, item: MusicItem, on: boolean): Promise<Pins> {
  const run = last.then(() => save(api, list, item, on));
  last = run.catch(() => {});
  return run;
}

async function save(api: Api, list: string, item: MusicItem, on: boolean): Promise<Pins> {
  const current = (await api.pins()).lists[list] ?? [];
  const rest = current.filter((p) => p.ref !== item.ref);
  if (on && rest.length >= MAX) throw new ListFull();
  return (await api.setPins(list, on ? [...rest, item] : rest)).lists;
}
