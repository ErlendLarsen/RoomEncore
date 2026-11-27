export type Background = "artwork" | "plain";
export interface Appearance { background: Background }

export const APPEARANCE_KEY = "roomencore.appearance";
const DEFAULTS: Appearance = { background: "artwork" };

export function loadAppearance(): Appearance {
  try {
    const a = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}") };
    return a.background === "artwork" || a.background === "plain" ? { background: a.background } : { ...DEFAULTS };
  } catch { return { ...DEFAULTS }; }
}
export function saveAppearance(a: Appearance) {
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(a)); } catch { /* private mode: keep defaults */ }
}
