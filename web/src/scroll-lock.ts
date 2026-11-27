export const LOCK_ATTR = "data-re-lock";

/** Mark <html> so theme.css stops the document scrolling while a sheet or pushed page is open. Idempotent. */
export function setScrollLock(on: boolean, root: HTMLElement = document.documentElement): void {
  if (on) root.setAttribute(LOCK_ATTR, "");
  else root.removeAttribute(LOCK_ATTR);
}
