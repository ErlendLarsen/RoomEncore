/** The shell's layout per device class, from the space the app gets, never the user-agent (decision 128). */
export type Layout = "phone" | "compact" | "split" | "wide";

/** `w`: the app's width; `h`: its visible height (px). Breakpoints: docs/guides/web-app.md#layouts. */
export function deviceLayout(w: number, h: number, segments = 1): Layout {
  if (w <= 0) return "phone"; // not laid out yet
  // Two screens side by side (a dual-screen phone opened flat): one pane per screen, whatever the total width.
  if (segments >= 2 && w >= 600 && h >= 500) return "split";
  if (w >= 1024) return "wide";
  if (w >= 600) return h >= 500 ? "split" : "phone";
  if (w < 360 || h < 1.6 * w) return "compact";
  return "phone";
}

/** How many screens sit side by side: 2 on a dual-screen phone opened flat (the browser reports the hinge), else 1. */
export function screenSegments(): number {
  return typeof window.matchMedia === "function" && window.matchMedia("(horizontal-viewport-segments: 2)").matches ? 2 : 1;
}

/** The spare third column needs the wide layout and 1280px, so each pane keeps 280px or more. */
export const SPARE_MIN = 1280;
export function hasSpare(l: Layout, w: number): boolean { return l === "wide" && w >= SPARE_MIN; }

export type Rail = "left" | "right" | null;

/** The side column the system keeps to itself (iPhone Duo: clock, Wi-Fi, camera), where the HIG puts the tab bar.
 *  One side only: a notched phone held sideways insets both. */
export function sideRail(left: number, right: number): Rail {
  if (right >= 70 && left < 40) return "right";
  if (left >= 70 && right < 40) return "left";
  return null;
}

/** An invisible element padded by the side safe areas: env() works in no media query, so they are measured.
 *  The right inset pads its top, so that left and right swapping changes its size. */
function insetProbe(): HTMLElement {
  const p = document.createElement("div");
  p.dataset.reInsets = "";
  p.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
    "padding-left:var(--safe-area-inset-left, env(safe-area-inset-left, 0px));" +
    "padding-top:var(--safe-area-inset-right, env(safe-area-inset-right, 0px))";
  document.documentElement.append(p);
  return p;
}

/** Calls `set` with `el`'s layout, whether the spare column fits and the side rail, now and whenever one changes. Returns stop. */
export function watchLayout(el: Element, set: (l: Layout, spare: boolean, rail: Rail) => void): () => void {
  let last = "";
  const probe = insetProbe();
  const check = () => {
    const r = el.getBoundingClientRect();
    const l = deviceLayout(r.width, Math.min(r.height, window.innerHeight), screenSegments());
    const spare = hasSpare(l, r.width);
    const pad = getComputedStyle(probe);
    const rail = sideRail(parseFloat(pad.paddingLeft) || 0, parseFloat(pad.paddingTop) || 0);
    const key = `${l}:${spare}:${rail}`;
    if (key !== last) { last = key; set(l, spare, rail); }
  };
  check();
  const ro = new ResizeObserver(check);
  ro.observe(el);
  // Its border box is the insets, so this also sees them change on a turn that keeps the size.
  ro.observe(probe, { box: "border-box" });
  window.addEventListener("resize", check);
  return () => {
    ro.disconnect();
    window.removeEventListener("resize", check);
    probe.remove();
  };
}
