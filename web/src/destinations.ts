export type Tab = "home" | "books" | "discover" | "system" | "search";

type Destination = { tab: Tab; label: string };

const STANDALONE: readonly Destination[] = [
  { tab: "home", label: "Home" },
  { tab: "books", label: "Library" },
  { tab: "discover", label: "Discover" },
  { tab: "system", label: "System" },
];
const HOUSE: readonly Destination[] = [
  { tab: "home", label: "Playing" },
  { tab: "search", label: "Search" },
  { tab: "books", label: "Library" },
];

/** The nav destinations, in order: four in the standalone app, the House panel's three tabs in House mode. */
export const destinations = (house: boolean): readonly Destination[] => (house ? HOUSE : STANDALONE);

/** The heading for a tab. Search is a route in standalone, so it has a title but no destination. */
export const titleOf = (tab: Tab, house: boolean): string =>
  destinations(house).find((d) => d.tab === tab)?.label ?? (tab === "search" ? "Search" : tab);

/** The overlay sheet `re-app` has open, or "none". */
export type SheetName = "none" | "player" | "speakers" | "group" | "queue" | "services" | "accounts" | "settings" | "automations" | "party"
  | "pair-phone" | "https" | "add-service";
