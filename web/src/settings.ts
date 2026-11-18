export type QueueAction = "play_next" | "remove";
export interface SwipeSettings { swipeRight: QueueAction; swipeLeft: QueueAction }

const KEY = "roomencore.swipe";
const DEFAULTS: SwipeSettings = { swipeRight: "play_next", swipeLeft: "remove" };

export function loadSwipeSettings(): SwipeSettings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { ...DEFAULTS }; }
}
export function saveSwipeSettings(s: SwipeSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: keep defaults */ }
}
