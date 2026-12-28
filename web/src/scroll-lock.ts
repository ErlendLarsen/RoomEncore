export const LOCK_ATTR = "data-re-lock";

/** Mark the app's scroller so it can't scroll while a sheet or pushed page is open. Idempotent. */
export function setScrollLock(on: boolean, scroller: HTMLElement): void {
  scroller.toggleAttribute(LOCK_ATTR, on);
}
