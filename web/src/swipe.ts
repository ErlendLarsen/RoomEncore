export type Swipe = "left" | "right";

/** A long drag (≥ 80px) or a quick flick (≥ 40px in ≤ 200ms), mostly horizontal. */
export function classifySwipe(dx: number, dy: number, dtMs: number): Swipe | null {
  const ax = Math.abs(dx);
  if (Math.abs(dy) >= ax / 2) return null;
  if (ax >= 80 || (ax >= 40 && dtMs <= 200)) return dx > 0 ? "right" : "left";
  return null;
}

/** Pointer handlers that report a swipe; `swiped` is true right after one, so the click that follows can be swallowed. */
export function swipeHandlers(on: (s: Swipe) => void) {
  let o: { x: number; y: number; t: number } | null = null;
  const h = {
    swiped: false,
    down(e: PointerEvent) {
      h.swiped = false;
      o = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    move(_e: PointerEvent) {},
    up(e: PointerEvent) {
      if (!o) return;
      const s = classifySwipe(e.clientX - o.x, e.clientY - o.y, e.timeStamp - o.t);
      o = null;
      if (s) { h.swiped = true; on(s); }
    },
    cancel() { o = null; },
  };
  return h;
}
