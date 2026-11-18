import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StateSocket, type SocketStatus } from "../src/socket";
import { FakeWebSocket } from "./fakes";

function make() {
  const statuses: SocketStatus[] = [];
  const messages: unknown[] = [];
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const s = new StateSocket("ws://h/api/v1/ws", "t", {
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    onMessage: (m) => messages.push(m), onStatus: (st) => statuses.push(st), document: doc,
  });
  return { s, statuses, messages, doc };
}
const last = () => FakeWebSocket.instances.at(-1)!;

describe("StateSocket", () => {
  beforeEach(() => { vi.useFakeTimers(); FakeWebSocket.instances = []; });
  afterEach(() => vi.useRealTimers());

  it("connects with the token in the query", () => {
    make().s.start();
    expect(last().url).toBe("ws://h/api/v1/ws?token=t");
  });

  it("reconnects with backoff after an abnormal close", () => {
    const { s } = make(); s.start();
    last().drop();
    vi.advanceTimersByTime(499); expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1); expect(FakeWebSocket.instances).toHaveLength(2);
    last().drop();
    vi.advanceTimersByTime(999); expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1); expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it("resets the backoff after a successful open", () => {
    const { s } = make(); s.start();
    last().drop(); vi.advanceTimersByTime(500);
    last().open(); last().drop();
    vi.advanceTimersByTime(500); expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it("stops on close code 4401 and reports unauthorized", () => {
    const { s, statuses } = make(); s.start();
    last().drop(4401);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(statuses.at(-1)).toBe("unauthorized");
  });

  it("opens only one socket when started twice", () => {
    const { s } = make(); s.start(); s.start();
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("parses messages and pings every 25 s", () => {
    const { s, messages } = make(); s.start(); last().open();
    last().receive({ type: "pong" });
    expect(messages).toEqual([{ type: "pong" }]);
    vi.advanceTimersByTime(25_000);
    expect(last().sent).toEqual([JSON.stringify({ type: "ping" })]);
  });

  it("stop() closes and never reconnects", () => {
    const { s } = make(); s.start(); s.stop();
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("treats a socket that never answers a ping as dead and reconnects", () => {
    const { s, statuses } = make(); s.start(); last().open();
    vi.advanceTimersByTime(25_000 + 9_999);
    expect(statuses.at(-1)).toBe("open");
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)).toBe("closed");
    expect(FakeWebSocket.instances[0]!.closed).toBe(true);
    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("any message after a ping counts as alive", () => {
    const { s, statuses } = make(); s.start(); last().open();
    vi.advanceTimersByTime(25_000); last().receive({ type: "pong" });
    vi.advanceTimersByTime(20_000);
    expect(statuses.at(-1)).toBe("open");
  });

  it("checks the socket at once when the page becomes visible again", () => {
    const { s, doc } = make(); s.start(); last().open();
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(last().sent).toEqual([JSON.stringify({ type: "ping" })]);
  });

  it("reconnects at once on wake instead of waiting out the backoff", () => {
    const { s, doc } = make(); s.start();
    for (let i = 0; i < 4; i++) { last().drop(); vi.runOnlyPendingTimers(); }
    last().drop(); // now waiting 8 s
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(FakeWebSocket.instances).toHaveLength(6);
  });
});
