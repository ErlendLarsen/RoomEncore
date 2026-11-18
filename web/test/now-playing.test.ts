import { describe, expect, it } from "vitest";
import "../src/views/now-playing";
import type { NowPlaying } from "../src/views/now-playing";
import { group } from "./fixtures";

async function mount() {
  const calls: string[] = [];
  const el = document.createElement("re-now-playing") as NowPlaying;
  el.group = group();
  el.actions = { next: (g: string) => calls.push(`next:${g}`), previous: (g: string) => calls.push(`prev:${g}`) } as never;
  document.body.append(el);
  await el.updateComplete;
  return { el, calls, art: el.shadowRoot!.querySelector<HTMLElement>("[data-art]")! };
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
  it("ignores a short drag", async () => {
    const { art, calls } = await mount();
    drag(art, 20);
    expect(calls).toEqual([]);
  });
});
