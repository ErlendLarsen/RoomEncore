import type { ServerMessage } from "./types";

export type SocketStatus = "connecting" | "open" | "closed" | "unauthorized";

export interface SocketOptions {
  WebSocketImpl?: typeof WebSocket;
  onMessage: (msg: ServerMessage) => void;
  onStatus: (status: SocketStatus) => void;
}

const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];
const PING_MS = 25_000;
const UNAUTHORIZED = 4401;

/** The state stream: reconnects with backoff, pings to keep NATs and proxies awake. */
export class StateSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(private url: string, private token: string, private opts: SocketOptions) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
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
      this.ping = setInterval(() => ws.send(JSON.stringify({ type: "ping" })), PING_MS);
    };
    ws.onmessage = (e: MessageEvent) => {
      if (this.ws === ws) this.opts.onMessage(JSON.parse(String(e.data)) as ServerMessage);
    };
    ws.onclose = (e: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearTimers();
      if (e.code === UNAUTHORIZED) {
        this.running = false;
        this.opts.onStatus("unauthorized");
        return;
      }
      this.opts.onStatus("closed");
      if (!this.running) return;
      const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!;
      this.attempt += 1;
      this.retry = setTimeout(() => this.connect(), delay);
    };
  }

  private clearTimers(): void {
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    this.retry = this.ping = null;
  }
}
