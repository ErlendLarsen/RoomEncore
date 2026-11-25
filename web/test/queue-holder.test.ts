import { describe, expect, it, vi } from "vitest";
import { QueueHolder, type HolderSession } from "../src/card/queue-holder";
import { group } from "./fixtures";

const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeSession(total = 3) {
  const listeners = new Set<(e: unknown) => void>();
  const calls: string[] = [];
  const version = { v: 1 };
  const session = {
    api: { getQueue: async (g: string, offset: number) => { calls.push(`${g}@${offset}`); return { items: [], total, queue_version: version.v }; } },
    store: { subscribe: (fn: (e: unknown) => void) => { listeners.add(fn); return () => listeners.delete(fn); } },
  } as unknown as HolderSession;
  return { session, calls, version, emit: (e: unknown) => listeners.forEach((f) => f(e)), listeners };
}

describe("QueueHolder", () => {
  it("has no model until it follows a group, then one per group id", () => {
    const f = fakeSession();
    const h = new QueueHolder(() => {});
    expect(h.model).toBeNull();
    h.bind(f.session);
    h.follow(group({ id: "g1" }));
    const m1 = h.model;
    expect(m1?.groupId).toBe("g1");
    h.follow(group({ id: "g1" }));
    expect(h.model).toBe(m1);
    h.follow(group({ id: "g2" }));
    expect(h.model?.groupId).toBe("g2");
    expect(h.model).not.toBe(m1);
  });

  it("bumps rev and calls onChange when the model changes", async () => {
    const f = fakeSession();
    const onChange = vi.fn();
    const h = new QueueHolder(onChange);
    h.bind(f.session);
    h.follow(group({ id: "g1" }));
    expect(h.rev).toBe(0);
    h.model!.ensure(0, 1);
    await flush();
    expect(h.rev).toBe(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("reloads on queue_changed for its group only, and when the group's queue_version moves", async () => {
    const f = fakeSession();
    const h = new QueueHolder(() => {});
    h.bind(f.session);
    h.follow(group({ id: "g1", queue_version: 1 }));
    h.model!.ensure(0, 1);
    await flush();
    f.calls.length = 0;
    f.emit({ type: "queue_changed", group_id: "other", queue_version: 5 });
    await flush();
    expect(f.calls).toEqual([]);
    f.emit({ type: "queue_changed", group_id: "g1", queue_version: 2 });
    await flush();
    expect(f.calls).toEqual(["g1@0"]);
    f.calls.length = 0;
    h.follow(group({ id: "g1", queue_version: 3 }));
    await flush();
    expect(f.calls).toEqual(["g1@0"]);
  });

  it("starts a new model when the session's store changes", () => {
    const a = fakeSession(), b = fakeSession();
    const h = new QueueHolder(() => {});
    h.bind(a.session);
    h.follow(group({ id: "g1" }));
    const m = h.model;
    h.bind(a.session);
    expect(h.model).toBe(m);
    expect(a.listeners.size).toBe(1);
    h.bind(b.session);
    expect(a.listeners.size).toBe(0);
    expect(b.listeners.size).toBe(1);
    expect(h.model).toBeNull();
    h.follow(group({ id: "g1" }));
    expect(h.model).not.toBe(m);
  });

  it("dispose unsubscribes, drops the model and ignores late answers", async () => {
    const f = fakeSession();
    const onChange = vi.fn();
    const h = new QueueHolder(onChange);
    h.bind(f.session);
    h.follow(group({ id: "g1" }));
    h.model!.ensure(0, 1);
    h.dispose();
    await flush();
    expect(h.model).toBeNull();
    expect(f.listeners.size).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
    h.follow(group({ id: "g1" })); // unbound: nothing to follow
    expect(h.model).toBeNull();
  });
});
