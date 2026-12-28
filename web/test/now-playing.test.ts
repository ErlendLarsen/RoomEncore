import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/now-playing";
import type { NowPlaying } from "../src/views/now-playing";
import { group } from "./fixtures";

afterEach(() => { document.body.replaceChildren(); }); // clears pending timers before teardown

const art = (n: number) => ({ position: n, track: { ...group().track!, title: `t${n}`, art_url: `http://a/${n}.jpg`, uri: `u${n}` } });

async function mount() {
  const calls: string[] = [];
  const el = document.createElement("re-now-playing") as NowPlaying;
  el.group = group({ queue_position: 1 });
  el.queue = { groupId: "LR", ensure() {}, item: (p: number) => (p >= 0 && p < 3 ? art(p) : undefined) } as never;
  el.actions = { next: (g: string) => calls.push(`next:${g}`), previous: (g: string) => calls.push(`prev:${g}`) } as never;
  document.body.append(el);
  await el.updateComplete;
  return { el, calls, art: el.shadowRoot!.querySelector<HTMLElement>("[data-rail]")! };
}

function drag(art: HTMLElement, dx: number) {
  const ev = (type: string, x: number) => new PointerEvent(type, { clientX: x, clientY: 100, pointerId: 1, bubbles: true });
  art.dispatchEvent(ev("pointerdown", 200));
  art.dispatchEvent(ev("pointermove", 200 + dx));
  art.dispatchEvent(ev("pointerup", 200 + dx));
}

describe("now playing art swipe", () => {
  it("skips to the next track on a left swipe", async () => {
    const { art, calls } = await mount();
    drag(art, -120);
    expect(calls).toEqual(["next:LR"]);
  });
  it("goes back on a right swipe", async () => {
    const { art, calls } = await mount();
    drag(art, 120);
    expect(calls).toEqual(["prev:LR"]);
  });
  it("shows the neighbouring covers beside the current one", async () => {
    const { el } = await mount();
    const src = (slot: string) => el.shadowRoot!.querySelector(`[data-slot=${slot}] img`)?.getAttribute("src");
    expect([src("prev"), src("next")]).toEqual(["http://a/0.jpg", "http://a/2.jpg"]);
  });
  it("keeps showing the next cover after the swipe until the speaker catches up", async () => {
    const { el, art: rail } = await mount();
    drag(rail, -120);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("t2");
  });
  it("has Shuffle and Repeat mode buttons that call the actions", async () => {
    const { el } = await mount();
    const calls: string[] = [];
    el.actions = { toggleShuffle: (g: string) => calls.push(`shuffle:${g}`), cycleRepeat: (g: string) => calls.push(`repeat:${g}`) } as never;
    await el.updateComplete;
    const b = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".ctl .mode")];
    expect(b[0]!.getAttribute("aria-pressed")).toBe("false");
    b[0]!.click(); b[1]!.click();
    expect(calls).toEqual(["shuffle:LR", "repeat:LR"]);
  });
  it("ignores a short drag", async () => {
    const { art, calls } = await mount();
    drag(art, 20);
    expect(calls).toEqual([]);
  });
  describe("player menu", () => {
    type Up = HTMLElement & { updateComplete: Promise<unknown> };
    const menu = (el: NowPlaying) => el.shadowRoot!.querySelector("re-player-menu") as Up;
    const row = (el: NowPlaying, id: string) => menu(el).shadowRoot!.querySelector<HTMLButtonElement>(`[data-menu=${id}]`)!;
    const openMenu = async (el: NowPlaying) => {
      el.shadowRoot!.querySelector<HTMLButtonElement>("[data-more]")!.click();
      await el.updateComplete; await menu(el).updateComplete;
    };
    const choice = (el: NowPlaying, label: string) =>
      [...el.shadowRoot!.querySelector("re-sleep-sheet")!.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.trim() === label)!;
    const openSleep = async (el: NowPlaying) => {
      await openMenu(el);
      row(el, "sleep").click();
      await el.updateComplete;
      await (el.shadowRoot!.querySelector("re-sleep-sheet") as Up).updateComplete;
    };
    it("has no extras row", async () => {
      const { el } = await mount();
      expect(el.shadowRoot!.querySelector(".extras")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-sleep]")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-crossfade]")).toBeNull();
    });
    it("the menu row shows the minutes left", async () => {
      const { el } = await mount();
      el.group = group({ sleep_timer_s: 1800, sleep_timer_at: Date.now() / 1000 - 7 * 60 });
      await openMenu(el);
      expect(row(el, "sleep").textContent).toContain("23 min left");
    });
    it("picks a time from the sheet, and Off clears it", async () => {
      const { el } = await mount();
      const calls: unknown[][] = [];
      el.actions = { setSleepTimer: (...a: unknown[]) => calls.push(a) } as never;
      await openSleep(el);
      expect(menu(el).hasAttribute("open")).toBe(false);
      choice(el, "30 min").click();
      choice(el, "Off").click();
      expect(calls).toEqual([["LR", 30], ["LR", null]]);
    });
    it("Escape closes only the sleep sheet, not the player", async () => {
      const { el } = await mount();
      const closed = vi.fn();
      el.addEventListener("close", closed);
      await openSleep(el);
      const sheet = el.shadowRoot!.querySelector("re-sleep-sheet") as Up;
      sheet.shadowRoot!.querySelector(".panel")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      await el.updateComplete;
      expect(closed).not.toHaveBeenCalled();
      expect(sheet.hasAttribute("open")).toBe(false);
    });
    it("marks the running choice", async () => {
      const { el } = await mount();
      el.group = group({ sleep_timer_s: 1800, sleep_timer_at: Date.now() / 1000 });
      await openSleep(el);
      expect(choice(el, "30 min").getAttribute("aria-pressed")).toBe("true");
      expect(choice(el, "Off").getAttribute("aria-pressed")).toBe("false");
    });
    it("toggles crossfade and closes the menu", async () => {
      const { el } = await mount();
      const calls: unknown[][] = [];
      el.actions = { setCrossfade: (...a: unknown[]) => calls.push(a) } as never;
      await openMenu(el);
      expect(row(el, "crossfade").getAttribute("aria-checked")).toBe("false");
      row(el, "crossfade").click();
      await el.updateComplete;
      expect(menu(el).hasAttribute("open")).toBe(false);
      el.group = group({ crossfade: true });
      await openMenu(el);
      row(el, "crossfade").click();
      expect(calls).toEqual([["LR", true], ["LR", false]]);
    });
    it("the menu follows the group", async () => {
      const { el } = await mount();
      await openMenu(el);
      el.group = group({ crossfade: true });
      await el.updateComplete; await menu(el).updateComplete;
      expect(menu(el).hasAttribute("open")).toBe(true);
      expect(row(el, "crossfade").getAttribute("aria-checked")).toBe("true");
    });
    it("EQ opens the EQ sheet", async () => {
      const { el } = await mount();
      el.speakers = [{ id: "LR", name: "Living Room", eq_supported: true } as never];
      await openMenu(el);
      row(el, "eq").click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("re-eq-sheet")!.hasAttribute("open")).toBe(true);
      expect(menu(el).hasAttribute("open")).toBe(false);
    });
    it("Escape in the EQ sheet closes only it", async () => {
      const { el } = await mount();
      el.speakers = [{ id: "LR", name: "Living Room", eq_supported: true } as never];
      const closed = vi.fn();
      el.addEventListener("close", closed);
      await openMenu(el);
      row(el, "eq").click();
      await el.updateComplete;
      const sheet = el.shadowRoot!.querySelector("re-eq-sheet") as Up;
      await sheet.updateComplete;
      sheet.shadowRoot!.querySelector(".panel")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      await el.updateComplete;
      expect(closed).not.toHaveBeenCalled();
      expect(sheet.hasAttribute("open")).toBe(false);
    });
    it("playlist-add uses the current position", async () => {
      const { el } = await mount();
      const on = vi.fn();
      el.addEventListener("playlist-add", (e) => on((e as CustomEvent).detail));
      await openMenu(el);
      el.group = group({ queue_position: 3 });
      await el.updateComplete; await menu(el).updateComplete;
      row(el, "playlist").click();
      expect(on).toHaveBeenCalledWith({ group_id: "LR", queue_position: 3 });
    });
  });
});

describe("now playing with several speakers", () => {
  const speaker = (id: string) => ({ id, name: id, volume: 20, muted: false }) as never;

  it("fits only the group slider on the first screen; the speaker sliders scroll below", async () => {
    const { el } = await mount();
    el.speakers = [speaker("A"), speaker("B")];
    await el.updateComplete;
    const root = el.shadowRoot!;
    const fold = root.querySelector(".fold")!;
    const [group, each] = [...root.querySelectorAll("re-volume-panel")];
    expect([group!.getAttribute("show"), each!.getAttribute("show")]).toEqual(["group", "speakers"]);
    expect([fold.contains(group!), fold.contains(each!)]).toEqual([true, false]);
  });

  it("keeps a single speaker's slider on the first screen", async () => {
    const { el } = await mount();
    el.speakers = [speaker("A")];
    await el.updateComplete;
    const panels = el.shadowRoot!.querySelectorAll(".fold re-volume-panel");
    expect(panels.length).toBe(1);
    expect(el.shadowRoot!.querySelectorAll("re-volume-panel").length).toBe(1);
  });
});

describe("now playing swipe slide", () => {
  const track = (n: number) => art(n).track;
  async function setup() {
    vi.useFakeTimers();
    const m = await mount();
    m.el.queue = { groupId: "LR", ensure() {}, item: (p: number) => (p >= 0 && p < 5 ? art(p) : undefined) } as never;
    m.el.group = group({ queue_position: 1, track: track(1) });
    await m.el.updateComplete;
    const img = (slot: string) => m.el.shadowRoot!.querySelector<HTMLImageElement>(`[data-slot=${slot}] img`);
    const srcs = () => ["prev", "cur", "next"].map((s) => img(s)?.getAttribute("src"));
    const src = (...n: number[]) => n.map((i) => `http://a/${i}.jpg`);
    const wait = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await m.el.updateComplete; };
    return { ...m, img, srcs, src, wait };
  }
  afterEach(() => { vi.useRealTimers(); });

  it("keeps the covers still while sliding, then makes the incoming <img> the current one", async () => {
    const { el, art: rail, img, srcs, src, wait } = await setup();
    const incoming = img("next");
    drag(rail, -120);
    await el.updateComplete;
    expect(srcs()).toEqual(src(0, 1, 2));
    await wait(300);
    expect(img("cur")).toBe(incoming);
    expect(srcs()).toEqual(src(1, 2, 3));
    // the speaker reports the new track before the queue has reloaded (a played song was removed)
    el.queue = { groupId: "LR", ensure() {}, item: (p: number) => art(p) } as never;
    el.group = group({ queue_position: 1, track: track(2) });
    await el.updateComplete;
    expect(img("cur")).toBe(incoming);
    expect(srcs()).toEqual(src(1, 2, 3));
  });

  it("takes a second swipe during the slide", async () => {
    const { el, calls, art: rail, srcs, src, wait } = await setup();
    drag(rail, -120);
    await wait(100);
    drag(rail, -120);
    await el.updateComplete;
    expect(calls).toEqual(["next:LR", "next:LR"]);
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("t3");
    await wait(200); // the first slide's timer must not end the second one early
    expect(srcs().slice(0, 2)).toEqual(src(1, 2));
    await wait(100);
    expect(srcs().slice(0, 2)).toEqual(src(2, 3));
    el.group = group({ queue_position: 2, track: track(2) }); // the first skip arrives
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("t3");
  });

  it("shows an already loaded cover at once", async () => {
    const { el, img } = await setup();
    img("cur")!.dispatchEvent(new Event("load"));
    const other = document.createElement("re-now-playing") as NowPlaying;
    other.group = el.group;
    document.body.append(other);
    await other.updateComplete;
    expect(other.shadowRoot!.querySelector("[data-slot=cur] img")!.hasAttribute("data-ready")).toBe(true);
  });
});

describe("now playing without neighbour covers", () => {
  const track = (n: string) => ({ ...group().track!, title: n, art_url: `http://a/${n}.jpg`, uri: n });
  async function alone() {
    const m = await mount();
    m.el.queue = null;
    m.el.group = group({ queue_position: 0, track: track("e1") });
    await m.el.updateComplete;
    const srcs = () => [...m.el.shadowRoot!.querySelectorAll("[data-slot=cur] img")].map((i) => i.getAttribute("src"));
    return { ...m, srcs };
  }

  it("keeps the old cover under the next song's until that has loaded", async () => {
    const { el, srcs } = await alone();
    el.shadowRoot!.querySelector("[data-slot=cur] img")!.dispatchEvent(new Event("load"));
    el.group = group({ queue_position: 0, track: track("e2") });
    await el.updateComplete;
    expect(srcs()).toEqual(["http://a/e1.jpg", "http://a/e2.jpg"]);
  });

  it("snaps back instead of sliding into blank, and still skips", async () => {
    const { el, art: rail, calls } = await alone();
    drag(rail, -120);
    drag(rail, 120);
    await el.updateComplete;
    expect(calls).toEqual(["next:LR", "prev:LR"]);
    expect(rail.style.transform).toBe("");
    expect(rail.hasAttribute("data-drag")).toBe(false);
  });
});

describe("now playing without a neighbour", () => {
  it("leaves the side empty rather than showing a blank box", async () => {
    const { el } = await mount();
    el.queue = null;
    el.group = group({ queue_position: 0, track: { ...group().track!, title: "solo", uri: "solo" } });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-slot=prev] .art")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-slot=next] .art")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-slot=cur] .art")).not.toBeNull();
  });
});
