/** The shell's layout per device class, from the space the app gets, never the user-agent (decision 128). */
export type Layout = "phone" | "compact" | "split" | "wide";

/** `w`: the app's width; `h`: its visible height (px). Breakpoints: docs/guides/web-app.md#layouts. */
export function deviceLayout(w: number, h: number): Layout {
  if (w <= 0) return "phone"; // not laid out yet
  if (w >= 1024) return "wide";
  if (w >= 600) return h >= 500 ? "split" : "phone";
  if (w < 360 || h < 1.6 * w) return "compact";
  return "phone";
}

/** Calls `set` with `el`'s layout now and whenever it or the window resizes, only when it changes. Returns stop. */
export function watchLayout(el: Element, set: (l: Layout) => void): () => void {
  let last: Layout | null = null;
  const check = () => {
    const r = el.getBoundingClientRect();
    const l = deviceLayout(r.width, Math.min(r.height, window.innerHeight));
    if (l !== last) set((last = l));
  };
  check();
  const ro = new ResizeObserver(check);
  ro.observe(el);
  window.addEventListener("resize", check);
  return () => {
    ro.disconnect();
    window.removeEventListener("resize", check);
  };
}
