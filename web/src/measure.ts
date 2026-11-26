/** Space a fixed dock takes from the bottom of the view, in px (decision 116). */
export function dockClearance(dock: DOMRect | null, viewBottom: number): number {
  if (!dock || dock.height === 0) return 0;
  return Math.max(0, Math.round(viewBottom - dock.top));
}

/** Writes `read()` px to `prop` on `host` now and whenever `el` or the window resizes. */
export function watchHeight(el: Element, host: HTMLElement, prop: string, read: () => number): () => void {
  const write = () => host.style.setProperty(prop, `${read()}px`);
  write();
  const ro = new ResizeObserver(write);
  ro.observe(el);
  window.addEventListener("resize", write);
  return () => {
    ro.disconnect();
    window.removeEventListener("resize", write);
  };
}
