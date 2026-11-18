export interface Call { url: string; init: RequestInit }

export function fakeFetch(responses: Array<{ status: number; body?: unknown }> = []) {
  const calls: Call[] = [];
  const fn = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift() ?? { status: 204 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status, headers: { "content-type": "application/json" },
    });
  };
  return { fn: fn as typeof fetch, calls };
}

export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  sent: string[] = [];
  closed = false;
  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; }
  open() { this.onopen?.(); }
  drop(code = 1006) { this.onclose?.({ code }); }
  receive(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}
