import type { ServerMessage, SocketHandle, SocketStatus } from "@roomencore/client";

/** The parts of Home Assistant's `hass` object the card uses. */
export interface HassLike {
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
  connection: {
    subscribeMessage<T>(cb: (m: T) => void, msg: Record<string, unknown>): Promise<() => void>;
  };
  user?: { is_admin?: boolean };
  themes?: { darkMode?: boolean };
  entities?: Record<string, { entity_id: string; platform?: string }>;
  states?: Record<string, { attributes: { friendly_name?: string } }>;
}

/** HA replaces `hass` often; pass a getter to always use the latest. */
export type HassSource = HassLike | (() => HassLike);

const current = (h: HassSource) => (typeof h === "function" ? h() : h);
const withEntry = (msg: Record<string, unknown>, entryId?: string) => (entryId ? { ...msg, entry_id: entryId } : msg);
const NULL_BODY = new Set([101, 204, 205, 304]);

/** A `fetch` for ApiClient that sends each call as one `roomencore/request` over HA's websocket. The integration adds the
 *  server token; headers (the client's dummy bearer) are never sent. Non-2xx comes back as a normal Response. */
export function haFetch(hass: HassSource, entryId?: string): typeof fetch {
  return async (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, "http://card.invalid");
    const msg: Record<string, unknown> = { type: "roomencore/request", method: init?.method ?? "GET", path: url.pathname + url.search };
    if (typeof init?.body === "string") msg.body = JSON.parse(init.body);
    init?.signal?.throwIfAborted();
    const call = current(hass).callWS<{ status: number; body?: unknown }>(withEntry(msg, entryId));
    const res = await (init?.signal ? abortable(call, init.signal) : call);
    const body = res.body === undefined || res.body === null || NULL_BODY.has(res.status) ? null : JSON.stringify(res.body);
    return new Response(body, { status: res.status, headers: { "content-type": "application/json" } });
  };
}

/** The WS call can't be cancelled, but the caller (search as you type) stops waiting for it. */
function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
type Incoming = ServerMessage | { type: "status"; status: "open" | "closed" };

/** The state stream over `roomencore/subscribe`. Server messages pass through; `status` messages become socket status,
 *  and a `state` while not open means the stream is back. HA's own websocket resubscribes after it reconnects;
 *  a refused subscribe is retried with backoff. */
export class HaSocket implements SocketHandle {
  private running = false;
  private status: SocketStatus = "closed";
  private unsub: (() => void) | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private hass: HassSource, private entryId: string | undefined,
              private onMessage: (m: ServerMessage) => void, private onStatus: (s: SocketStatus) => void) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.set("connecting");
    this.subscribe();
  }

  stop(): void {
    this.running = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.unsub?.();
    this.unsub = null;
    this.set("closed");
  }

  private subscribe(): void {
    const msg = withEntry({ type: "roomencore/subscribe" }, this.entryId);
    current(this.hass).connection.subscribeMessage<Incoming>((m) => this.receive(m), msg).then((unsub) => {
      if (!this.running) return unsub();
      this.attempt = 0;
      this.unsub = unsub;
    }, () => {
      if (!this.running) return;
      this.set("closed");
      const delay = BACKOFF_MS[Math.min(this.attempt++, BACKOFF_MS.length - 1)]!;
      this.retry = setTimeout(() => { this.retry = null; if (this.running) this.subscribe(); }, delay);
    });
  }

  private receive(m: Incoming): void {
    if (!this.running) return;
    if (m.type === "status") return this.set(m.status);
    if (m.type === "state") this.set("open");
    this.onMessage(m);
  }

  private set(s: SocketStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }
}
