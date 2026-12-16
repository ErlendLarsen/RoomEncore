import type { Group } from "@roomencore/client";

/** Seconds into the track at `nowMs`: ticks from position_s at position_at while playing, capped at the duration. */
export function progressAt(g: Group, nowMs: number): number | null {
  if (g.position_s === null) return null;
  if (g.playback !== "playing" || g.position_at === null) return g.position_s;
  const pos = g.position_s + Math.max(0, nowMs / 1000 - g.position_at);
  return Math.min(pos, g.track?.duration_s ?? Infinity);
}

/** m:ss */
export function clock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** An ISO date as the locale writes it; a date alone is that day here, not UTC midnight. */
export function shortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { dateStyle: "short" }).format(d);
}

/** Whole minutes left on the sleep timer at `nowS` epoch seconds (rounded up), or null when it is off or has run out. */
export function sleepLeftMin(g: Group, nowS: number): number | null {
  if (g.sleep_timer_s === null || g.sleep_timer_at === null) return null;
  const left = g.sleep_timer_s - Math.max(0, nowS - g.sleep_timer_at);
  return left > 0 ? Math.ceil(left / 60) : null;
}
