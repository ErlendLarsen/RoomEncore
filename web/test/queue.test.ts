import { describe, expect, it, vi } from "vitest";
import type { QueueItem, Track } from "@roomencore/client";
import { QueueModel, playNextTarget, startTimes } from "../src/queue-model";
import { classifySwipe } from "../src/swipe";
import { loadSwipeSettings } from "../src/settings";
import "../src/views/queue-view";
import type { QueueView } from "../src/views/queue-view";
import { group } from "./fixtures";

const track = (title: string, duration_s: number | null): Track =>
  ({ title, artist: "A", album: null, art_url: null, duration_s, uri: title, service: null });
const items = (durs: Array<number | null>, from = 0): QueueItem[] => durs.map((d, i) => ({ position: from + i, track: track(`t${from + i}`, d) }));

function fakeQueueApi(total: number) {
  const calls: Array<[string, number, number]> = [];
  const api = {
    calls,
    version: 1,
    getQueue: async (g: string, offset: number, limit: number) => {
      calls.push([g, offset, limit]);
      const n = Math.max(0, Math.min(limit, total - offset));
      return { items: items(Array(n).fill(200), offset), total, queue_version: api.version };
    },
  };
  return api;
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("startTimes", () => {
  it("chains from the rest of the current track", () => {
    const now = 1_000_000;
    const t = startTimes(items([200, 180, 240]), 0, 30, now);
    expect(t.get(1)!.getTime()).toBe(now + 170_000);
    expect(t.get(2)!.getTime()).toBe(now + 350_000);
  });
  it("stops after an unknown duration", () => {
    const t = startTimes(items([200, null, 240, 100]), 0, 30, 0);
    expect(t.has(1)).toBe(true);
    expect(t.has(2)).toBe(false);
    expect(t.has(3)).toBe(false);
  });
});

describe("classifySwipe", () => {
  it("a long drag right", () => expect(classifySwipe(90, 5, 400)).toBe("right"));
  it("a fast flick left", () => expect(classifySwipe(-45, 3, 150)).toBe("left"));
  it("too vertical", () => expect(classifySwipe(50, 40, 300)).toBeNull());
  it("too short and slow", () => expect(classifySwipe(60, 0, 400)).toBeNull());
});

describe("playNextTarget", () => {
  it("lands right after the current item when moving from after it", () => expect(playNextTarget(10, 3)).toBe(4));
  it("lands right after it when moving from before it (the current item shifts up)", () => expect(playNextTarget(1, 3)).toBe(3));
});

describe("swipe settings", () => {
  it("default to right = play next, left = remove", () => {
    localStorage.clear();
    expect(loadSwipeSettings()).toEqual({ swipeRight: "play_next", swipeLeft: "remove" });
  });
});

describe("QueueModel", () => {
  it("refetches the visible page on queue_changed for its group only", async () => {
    const api = fakeQueueApi(300);
    const m = new QueueModel(api, "LR", () => {});
    m.ensure(0, 20);
    await flush();
    expect(api.calls).toEqual([["LR", 0, 100]]);
    m.onQueueChanged("OTHER", 2);
    await flush();
    expect(api.calls.length).toBe(1);
    api.version = 2;
    m.onQueueChanged("LR", 2);
    await flush();
    expect(api.calls).toEqual([["LR", 0, 100], ["LR", 0, 100]]);
  });

  it("catches up when the group's queue_version moved while events were missed", async () => {
    const api = fakeQueueApi(300);
    const m = new QueueModel(api, "LR", () => {});
    m.ensure(0, 20);
    await flush();
    m.sync(1);
    await flush();
    expect(api.calls.length).toBe(1); // same version: nothing to do
    api.version = 5;
    m.sync(5); m.sync(5); // a second state push before the reload lands
    await flush();
    expect(api.calls.length).toBe(2);
    m.sync(5);
    await flush();
    expect(api.calls.length).toBe(2);
  });

  it("loads only the pages a range needs", async () => {
    const api = fakeQueueApi(2166);
    const m = new QueueModel(api, "LR", () => {});
    m.ensure(950, 1010);
    await flush();
    expect(api.calls.map((c) => c[1])).toEqual([900, 1000]);
    expect(m.total).toBe(2166);
    expect(m.item(1005)?.track.title).toBe("t1005");
  });
});

describe("<re-queue>", () => {
  it("renders fewer than 60 rows for a 2,166-item queue", async () => {
    const m = new QueueModel(fakeQueueApi(2166), "LR", () => {});
    m.ensure(0, 40);
    await flush();
    const el = document.createElement("re-queue") as QueueView;
    el.open = true;
    el.group = group({ queue_position: 0 });
    el.model = m;
    document.body.append(el);
    await el.updateComplete;
    const rows = el.shadowRoot!.querySelectorAll("[data-row]").length;
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThan(60);
  });
});

describe("queue swipe settings on open", () => {
  it("the queue re-reads settings on open", async () => {
    localStorage.clear();
    const m = new QueueModel(fakeQueueApi(5), "LR", () => {});
    m.ensure(0, 5);
    await flush();
    const removeFromQueue = vi.fn(async () => undefined);
    const el = document.createElement("re-queue") as QueueView;
    el.group = group({ queue_position: 0 });
    el.model = m;
    el.actions = { removeFromQueue } as never;
    document.body.append(el);
    await el.updateComplete;
    localStorage.setItem("roomencore.swipe", JSON.stringify({ swipeRight: "remove" }));
    el.open = true;
    await el.updateComplete;
    const row = el.shadowRoot!.querySelectorAll<HTMLElement>(".row")[1]!;
    const ev = (type: string, x: number, t: number) => {
      const e = new PointerEvent(type, { clientX: x, clientY: 10, pointerId: 1, button: 0, bubbles: true });
      Object.defineProperty(e, "timeStamp", { value: t });
      row.dispatchEvent(e);
    };
    row.setPointerCapture = () => {};
    ev("pointerdown", 10, 1000); ev("pointermove", 110, 1300); ev("pointerup", 110, 1400);
    await vi.waitFor(() => expect(removeFromQueue).toHaveBeenCalledWith("LR", 1));
    localStorage.clear();
  });
});

describe("queue sheet drag-to-close", () => {
  async function drag(dy: number, ms: number) {
    const el = document.createElement("re-queue") as QueueView;
    el.open = true;
    document.body.append(el);
    await el.updateComplete;
    let closed = 0;
    el.addEventListener("close", () => closed++);
    const head = el.shadowRoot!.querySelector<HTMLElement>(".head")!;
    const ev = (type: string, y: number, t: number) => {
      const e = new PointerEvent(type, { clientX: 10, clientY: y, pointerId: 1, button: 0, bubbles: true });
      Object.defineProperty(e, "timeStamp", { value: t });
      head.dispatchEvent(e);
    };
    ev("pointerdown", 100, 1000);
    ev("pointermove", 100 + dy, 1000 + ms);
    const panel = el.shadowRoot!.querySelector<HTMLElement>(".panel")!;
    const during = panel.style.transform;
    ev("pointerup", 100 + dy, 1000 + ms);
    return { closed, during, after: panel.style.transform };
  }
  it("closes after a 120px drag", async () => {
    const r = await drag(120, 600);
    expect(r.closed).toBe(1);
    expect(r.during).toBe("translateY(120px)");
  });
  it("snaps back after a short slow drag", async () => {
    const r = await drag(40, 400);
    expect(r.closed).toBe(0);
    expect(r.after).toBe("");
  });
  it("closes on a flick", async () => expect((await drag(50, 120)).closed).toBe(1));
  it("never follows upward", async () => expect((await drag(-80, 300)).during).toBe("translateY(0px)"));
});

describe("queue opens at current", () => {
  it("scrolls once rows arrive after opening at total 0", async () => {
    const api = fakeQueueApi(0);
    const m = new QueueModel(api, "LR", () => el.requestUpdate());
    const el = document.createElement("re-queue") as QueueView;
    el.open = true;
    el.group = group({ queue_position: 20 });
    el.model = m;
    document.body.append(el);
    await el.updateComplete;
    await flush();
    await el.updateComplete;
    const list = el.shadowRoot!.querySelector<HTMLElement>(".list")!;
    expect(m.total).toBe(0);
    list.scrollTop = 0; // a browser clamps the scroll while the list is empty
    const real = fakeQueueApi(50);
    (m as unknown as { api: typeof real }).api = real;
    m.reload();
    await flush();
    await el.updateComplete;
    expect(m.total).toBe(50);
    expect(list.scrollTop).toBe(19 * 60);
    list.scrollTop = 0;
    m.reload();
    await flush();
    await el.updateComplete;
    expect(list.scrollTop).toBe(0);
  });
});
