import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StateSocket, type SocketStatus } from "../src/socket";
import { FakeWebSocket } from "./fakes";

function make() {
  const statuses: SocketStatus[] = [];
  const messages: unknown[] = [];
  const s = new StateSocket("ws://h/api/v1/ws", "t", {
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    onMessage: (m) => messages.push(m), onStatus: (st) => statuses.push(st),
  });
  return { s, statuses, messages };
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
});
