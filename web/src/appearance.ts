export type Background = "artwork" | "plain";
export interface Appearance { background: Background; [key: string]: unknown }

export const APPEARANCE_KEY = "roomencore.appearance";
const DEFAULTS: Appearance = { background: "artwork" };

export function loadAppearance(): Appearance {
  try {
    const p = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}");
    if (typeof p !== "object" || p === null || Array.isArray(p)) return { ...DEFAULTS };
    return { ...p, background: p.background === "plain" ? "plain" : "artwork" };
  } catch { return { ...DEFAULTS }; }
}
export function saveAppearance(a: Appearance) {
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify(a)); } catch { /* private mode: keep defaults */ }
}
