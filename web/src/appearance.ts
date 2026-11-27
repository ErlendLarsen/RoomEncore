export type Background = "artwork" | "plain";
export type Side = "favourites" | "radio";
export interface Appearance { background: Background; side: Side; [key: string]: unknown }

export const APPEARANCE_KEY = "roomencore.appearance";
const DEFAULTS: Appearance = { background: "artwork", side: "favourites" };

export function loadAppearance(): Appearance {
  try {
    const p = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}");
    if (typeof p !== "object" || p === null || Array.isArray(p)) return { ...DEFAULTS };
    return { ...p, background: p.background === "plain" ? "plain" : "artwork", side: p.side === "radio" ? "radio" : "favourites" };
  } catch { return { ...DEFAULTS }; }
}
/** Merges `patch` over what is stored, so saving one key keeps the others. */
export function saveAppearance(patch: Partial<Appearance>): void {
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ ...loadAppearance(), ...patch })); } catch { /* private mode: keep defaults */ }
}
