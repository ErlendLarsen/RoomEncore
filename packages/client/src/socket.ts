import type { ServerMessage } from "./types";

export type SocketStatus = "connecting" | "open" | "closed" | "unauthorized";

export interface SocketOptions {
  WebSocketImpl?: typeof WebSocket;
  onMessage: (msg: ServerMessage) => void;
  onStatus: (status: SocketStatus) => void;
  /** Wakes the socket when the page becomes visible; defaults to the real document. */
  document?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
}

const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];
const PING_MS = 25_000;
const PONG_DEADLINE_MS = 10_000;
const UNAUTHORIZED = 4401;

/** The state stream: reconnects with backoff, pings to keep NATs and proxies awake, and drops a socket
 *  that stops answering (a phone that slept or changed Wi-Fi keeps a dead socket "open"). */
export class StateSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private deadline: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(private url: string, private token: string, private opts: SocketOptions) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.doc?.addEventListener("visibilitychange", this.onVisible);
    this.connect();
  }

  private get doc() { return this.opts.document ?? globalThis.document; }

  private onVisible = () => {
    if (!this.running || this.doc?.visibilityState !== "visible") return;
    if (this.ws) return this.sendPing(this.ws);
    this.clearTimers();
    this.attempt = 0;
    this.connect();
  };

  stop(): void {
    this.running = false;
    this.doc?.removeEventListener("visibilitychange", this.onVisible);
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.opts.onStatus("closed");
  }

  private connect(): void {
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    const ws = new Impl(`${this.url}?token=${encodeURIComponent(this.token)}`);
    this.ws = ws;
    this.opts.onStatus("connecting");
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.opts.onStatus("open");
      this.ping = setInterval(() => this.sendPing(ws), PING_MS);
    };
    ws.onmessage = (e: MessageEvent) => {
      if (this.ws !== ws) return;
      if (this.deadline) clearTimeout(this.deadline);
      this.deadline = null;
      this.opts.onMessage(JSON.parse(String(e.data)) as ServerMessage);
    };
    ws.onclose = (e: CloseEvent) => this.closed(ws, e.code);
  }

  private sendPing(ws: WebSocket): void {
    try { ws.send(JSON.stringify({ type: "ping" })); } catch { /* still connecting; the deadline decides */ }
    this.deadline ??= setTimeout(() => { ws.close(); this.closed(ws, 1006); }, PONG_DEADLINE_MS);
  }

  private closed(ws: WebSocket, code: number): void {
    if (this.ws !== ws) return;
    this.ws = null;
    this.clearTimers();
    if (code === UNAUTHORIZED) {
      this.running = false;
      this.opts.onStatus("unauthorized");
      return;
    }
    this.opts.onStatus("closed");
    if (!this.running) return;
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!;
    this.attempt += 1;
    this.retry = setTimeout(() => this.connect(), delay);
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    if (this.deadline) clearTimeout(this.deadline);
    this.retry = this.ping = this.deadline = null;
  }
}
