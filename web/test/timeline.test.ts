import { afterEach, describe, expect, it } from "vitest";
import type { Group } from "@roomencore/client";
import "../src/views/now-playing";
import "../src/views/home-view";
import "../src/views/house-home";
import "../src/views/mini-player";
import { group, household } from "./fixtures";

afterEach(() => { document.body.replaceChildren(); });

const base = group().track!;
const station = group({ queue_position: null, track: { ...base, duration_s: null, kind: "radio", source: "Radio One" } });
const episode = group({ queue_position: null, track: { ...base, kind: "podcast" } });
const tv = group({ audio_format: { source: "tv", input_format: "Dolby Atmos", badges: [] } as unknown as Group["audio_format"] });
const music = group();

async function mount(tag: string, g: Group) {
  const el = document.createElement(tag) as HTMLElement & { group: Group; state?: unknown; updateComplete: Promise<unknown> };
  el.group = g;
  if (tag === "re-home" || tag === "re-house-home") el.state = household(g);
  document.body.append(el);
  await el.updateComplete;
  const r = el.shadowRoot!;
  const hidden = (label: string) => {
    const b = r.querySelector<HTMLElement>(`[aria-label^="${label}"]`);
    return !b || b.hasAttribute("data-none") || b.style.visibility === "hidden";
  };
  return { r, hidden };
}

const BAR: Record<string, string> = { "re-now-playing": "input[aria-label=Seek], .times", "re-house-home": ".stage .bar, .times", "re-home": ".now .bar" };

describe("TV art", () => {
  const swipe = (el: Element) => {
    const at = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 0, pointerId: 1, bubbles: true }));
    at("pointerdown", 300); at("pointermove", 20); at("pointerup", 20);
  };
  it.each(["re-now-playing", "re-house-home"])("%s does not skip when swiped", async (tag) => {
    const calls: string[] = [];
    const { r } = await mount(tag, tv);
    const host = (r as ShadowRoot).host as HTMLElement & { actions: unknown; updateComplete: Promise<unknown> };
    host.actions = { next: () => calls.push("next"), previous: () => calls.push("previous") };
    await host.updateComplete;
    swipe(r.querySelector("[data-rail], [data-cover]")!);
    expect(calls).toEqual([]);
    expect(r.querySelector("[data-slot=next]")).toBeNull();
  });
});

describe("seek drag", () => {
  it("is forgotten when the source loses its bar", async () => {
    const { r } = await mount("re-now-playing", music);
    const host = (r as ShadowRoot).host as HTMLElement & { group: Group; updateComplete: Promise<unknown> };
    const seek = r.querySelector<HTMLInputElement>("input[aria-label=Seek]")!;
    seek.value = "150";
    seek.dispatchEvent(new Event("input"));
    host.group = station; await host.updateComplete;
    host.group = music; await host.updateComplete;
    expect(r.querySelector<HTMLInputElement>("input[aria-label=Seek]")!.value).not.toBe("150");
  });
});

describe.each(Object.keys(BAR))("%s timeline", (tag) => {
  it("shows Live instead of a bar for a station", async () => {
    const { r } = await mount(tag, station);
    expect(r.querySelector(BAR[tag]!)).toBeNull();
    expect(r.querySelector("[data-live]")?.textContent?.trim()).toBe("Live");
  });
  it("has neither on the TV input", async () => {
    const { r } = await mount(tag, tv);
    expect(r.querySelector(BAR[tag]!)).toBeNull();
    expect(r.querySelector("[data-live]")).toBeNull();
  });
  it("keeps the bar for music and for an episode with a duration", async () => {
    for (const g of [music, episode]) expect((await mount(tag, g)).r.querySelector(BAR[tag]!)).not.toBeNull();
  });
});

describe.each(["re-now-playing", "re-house-home"])("%s transport", (tag) => {
  it("hides shuffle, repeat and skip for a station, an episode and TV", async () => {
    for (const g of [station, episode, tv]) {
      const { hidden } = await mount(tag, g);
      expect(["Shuffle", "Repeat", "Previous", "Next"].map(hidden)).toEqual([true, true, true, true]);
    }
  });
  it("shows them for queued music", async () => {
    const { hidden } = await mount(tag, music);
    expect(["Shuffle", "Repeat", "Previous", "Next"].map(hidden)).toEqual([false, false, false, false]);
  });
});

it("re-mini-player hides skip on the TV input", async () => {
  const { hidden } = await mount("re-mini-player", tv);
  expect([hidden("Previous"), hidden("Next")]).toEqual([true, true]);
});
