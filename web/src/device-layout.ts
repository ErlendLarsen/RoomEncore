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

/** The spare third column needs the wide layout and 1280px, so each pane keeps 280px or more. */
export const SPARE_MIN = 1280;
export function hasSpare(l: Layout, w: number): boolean { return l === "wide" && w >= SPARE_MIN; }

/** Calls `set` with `el`'s layout (and whether the spare column fits) now and whenever either changes. Returns stop. */
export function watchLayout(el: Element, set: (l: Layout, spare: boolean) => void): () => void {
  let last = "";
  const check = () => {
    const r = el.getBoundingClientRect();
    const l = deviceLayout(r.width, Math.min(r.height, window.innerHeight));
    const spare = hasSpare(l, r.width);
    const key = `${l}:${spare}`;
    if (key !== last) { last = key; set(l, spare); }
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
