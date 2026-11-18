import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Re-renders the host once a second so progress bars move between server pushes. */
export class Ticker implements ReactiveController {
  private id: ReturnType<typeof setInterval> | null = null;
  constructor(private host: ReactiveControllerHost) { host.addController(this); }
  hostConnected() { this.id = setInterval(() => this.host.requestUpdate(), 1000); }
  hostDisconnected() { if (this.id) clearInterval(this.id); }
}
