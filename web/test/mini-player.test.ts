import { describe, expect, it, vi } from "vitest";
import "../src/views/mini-player";
import type { MiniPlayer } from "../src/views/mini-player";
import type { Actions } from "../src/actions";
import { group } from "./fixtures";

async function mount(over = {}) {
  const actions = { previous: vi.fn(), togglePlay: vi.fn(), next: vi.fn(), setGroupVolume: vi.fn() };
  const el = document.createElement("re-mini-player") as MiniPlayer;
  el.group = group(over);
  el.actions = actions as unknown as Actions;
  document.body.append(el);
  await el.updateComplete;
  return { el, actions, q: (s: string) => el.shadowRoot!.querySelector<HTMLElement>(s)! };
}

describe("<re-mini-player>", () => {
  it("labels the button by what it will do", async () => {
    const { el, q } = await mount({ playback: "playing" });
    expect(q("[data-play]").getAttribute("aria-label")).toBe("Pause");
    el.group = group({ playback: "paused" });
    await el.updateComplete;
    expect(q("[data-play]").getAttribute("aria-label")).toBe("Play");
  });

  it("shows title and artist", async () => {
    const { q } = await mount();
    expect(q(".t").textContent).toContain("Dreams");
    expect(q(".t").textContent).toContain("Fleetwood Mac");
  });

  it("transport buttons call actions and do not expand", async () => {
    const { el, actions, q } = await mount();
    const expand = vi.fn();
    el.addEventListener("expand", expand);
    q("[aria-label=Previous]").click();
    q("[data-play]").click();
    q("[aria-label=Next]").click();
    expect(actions.previous).toHaveBeenCalledWith("LR");
    expect(actions.togglePlay).toHaveBeenCalledWith("LR");
    expect(actions.next).toHaveBeenCalledWith("LR");
    expect(expand).not.toHaveBeenCalled();
  });

  it("the Queue button emits a bubbling composed queue event", async () => {
    const { q } = await mount();
    const ev = vi.fn();
    document.addEventListener("queue", ev);
    q("[aria-label=Queue]").click();
    document.removeEventListener("queue", ev);
    expect(ev).toHaveBeenCalledOnce();
    const e = ev.mock.calls[0]![0] as Event;
    expect(e.bubbles && e.composed).toBe(true);
  });

  it("the Speakers button emits a bubbling composed group event", async () => {
    const { q } = await mount();
    const ev = vi.fn();
    document.addEventListener("group", ev);
    q("[aria-label=Speakers]").click();
    document.removeEventListener("group", ev);
    expect(ev).toHaveBeenCalledOnce();
    const e = ev.mock.calls[0]![0] as Event;
    expect(e.bubbles && e.composed).toBe(true);
  });

  it("tapping the text area expands", async () => {
    const { el, q } = await mount();
    const expand = vi.fn();
    el.addEventListener("expand", expand);
    q("button.open").click();
    expect(expand).toHaveBeenCalledOnce();
  });

  it("has a labelled group volume strip", async () => {
    const { actions, q } = await mount();
    const v = q("re-volume");
    expect(v.getAttribute("label")).toBe("Volume for Living Room + Kitchen");
    v.dispatchEvent(new CustomEvent("volume", { detail: 55 }));
    expect(actions.setGroupVolume).toHaveBeenCalledWith("LR", 55);
  });
});
