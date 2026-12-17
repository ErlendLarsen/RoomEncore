export type Background = "artwork" | "plain";
export type Side = "favourites" | "radio";
export const DATE_FORMATS = { dmy: "DD/MM/YY", dmy4: "DD/MM/YYYY", mdy: "MM/DD/YY", iso: "YYYY-MM-DD" } as const;
export type DateFormat = keyof typeof DATE_FORMATS;
export interface Appearance { background: Background; side: Side; queue: boolean; dates: DateFormat; [key: string]: unknown }

export const APPEARANCE_KEY = "roomencore.appearance";
const DEFAULTS: Appearance = { background: "artwork", side: "favourites", queue: false, dates: "dmy" };

export function loadAppearance(): Appearance {
  try {
    const p = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}");
    if (typeof p !== "object" || p === null || Array.isArray(p)) return { ...DEFAULTS };
    return { ...p, background: p.background === "plain" ? "plain" : "artwork", side: p.side === "radio" ? "radio" : "favourites", queue: p.queue === true, dates: Object.hasOwn(DATE_FORMATS, p.dates) ? p.dates : "dmy" };
  } catch { return { ...DEFAULTS }; }
}
/** True once the user has chosen whether Home shows the queue, so a default (such as the second screen of a dual-screen phone) must not override it. */
export function hasQueuePref(): boolean {
  try { return Object.hasOwn(JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "{}"), "queue"); } catch { return false; }
}
/** Merges `patch` over what is stored, so saving one key keeps the others. */
export function saveAppearance(patch: Partial<Appearance>): void {
  try { localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ ...loadAppearance(), ...patch })); } catch { /* private mode: keep defaults */ }
}
