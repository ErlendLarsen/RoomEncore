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
