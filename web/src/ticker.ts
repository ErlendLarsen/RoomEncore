import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Re-renders the host once a second so progress bars move between server pushes, but only while `active()`
 *  (shown and playing): a paused or hidden view never redraws on a timer. */
export class Ticker implements ReactiveController {
  private id: ReturnType<typeof setInterval> | null = null;
  constructor(private host: ReactiveControllerHost, private active: () => boolean = () => true) { host.addController(this); }
  hostConnected() { this.id = setInterval(() => { if (!document.hidden && this.active()) this.host.requestUpdate(); }, 1000); }
  hostDisconnected() { if (this.id) clearInterval(this.id); this.id = null; }
}
