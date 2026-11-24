import { describe, expect, it, vi } from "vitest";
import "../src/views/now-playing";
import type { NowPlaying } from "../src/views/now-playing";
import { group } from "./fixtures";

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
  describe("sleep timer and crossfade", () => {
    const btn = (el: NowPlaying, sel: string) => el.shadowRoot!.querySelector<HTMLButtonElement>(sel)!;
    const choice = (el: NowPlaying, label: string) =>
      [...el.shadowRoot!.querySelector("re-sleep-sheet")!.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.trim() === label)!;
    it("labels the button 'Sleep timer', or the minutes left while running", async () => {
      const { el } = await mount();
      expect(btn(el, "[data-sleep]").textContent!.trim()).toBe("Sleep timer");
      el.group = group({ sleep_timer_s: 1800, sleep_timer_at: Date.now() / 1000 - 7 * 60 });
      await el.updateComplete;
      expect(btn(el, "[data-sleep]").textContent!.trim()).toBe("23 min");
    });
    it("picks a time from the sheet, and Off clears it", async () => {
      const { el } = await mount();
      const calls: unknown[][] = [];
      el.actions = { setSleepTimer: (...a: unknown[]) => calls.push(a) } as never;
      btn(el, "[data-sleep]").click();
      await el.updateComplete;
      const sheet = el.shadowRoot!.querySelector("re-sleep-sheet") as HTMLElement & { updateComplete: Promise<unknown> };
      await sheet.updateComplete;
      choice(el, "30 min").click();
      choice(el, "Off").click();
      expect(calls).toEqual([["LR", 30], ["LR", null]]);
    });
    it("Escape closes only the sleep sheet, not the player", async () => {
      const { el } = await mount();
      const closed = vi.fn();
      el.addEventListener("close", closed);
      btn(el, "[data-sleep]").click();
      await el.updateComplete;
      const sheet = el.shadowRoot!.querySelector("re-sleep-sheet") as HTMLElement & { updateComplete: Promise<unknown> };
      await sheet.updateComplete;
      const panel = sheet.shadowRoot!.querySelector(".panel")!;
      panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
      await el.updateComplete;
      expect(closed).not.toHaveBeenCalled();
      expect(sheet.hasAttribute("open")).toBe(false);
    });
    it("marks the running choice", async () => {
      const { el } = await mount();
      el.group = group({ sleep_timer_s: 1800, sleep_timer_at: Date.now() / 1000 });
      await el.updateComplete;
      const sheet = el.shadowRoot!.querySelector("re-sleep-sheet") as HTMLElement & { updateComplete: Promise<unknown> };
      await sheet.updateComplete;
      expect(choice(el, "30 min").getAttribute("aria-pressed")).toBe("true");
      expect(choice(el, "Off").getAttribute("aria-pressed")).toBe("false");
    });
    it("toggles crossfade", async () => {
      const { el } = await mount();
      const calls: unknown[][] = [];
      el.actions = { setCrossfade: (...a: unknown[]) => calls.push(a) } as never;
      expect(btn(el, "[data-crossfade]").getAttribute("aria-pressed")).toBe("false");
      btn(el, "[data-crossfade]").click();
      el.group = group({ crossfade: true });
      await el.updateComplete;
      btn(el, "[data-crossfade]").click();
      expect(calls).toEqual([["LR", true], ["LR", false]]);
    });
  });
});
