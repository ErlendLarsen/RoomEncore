export type Swipe = "left" | "right";

/** A long drag (≥ 80px) or a quick flick (≥ 40px in ≤ 200ms), mostly horizontal. */
export function classifySwipe(dx: number, dy: number, dtMs: number): Swipe | null {
  const ax = Math.abs(dx);
  if (Math.abs(dy) >= ax / 2) return null;
  if (ax >= 80 || (ax >= 40 && dtMs <= 200)) return dx > 0 ? "right" : "left";
  return null;
}
