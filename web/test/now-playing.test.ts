import { describe, expect, it } from "vitest";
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
});
