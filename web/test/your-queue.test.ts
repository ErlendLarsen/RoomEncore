import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import "../src/views/queue-view";
import "../src/views/mini-player";
import type { QueueView } from "../src/views/queue-view";
import { yourQueue, yourQueueStyles } from "../src/views/your-queue";
import { HomeView } from "../src/views/home-view";
import { HouseHome } from "../src/views/house-home";
import { shortDate } from "../src/progress";
import { saveAppearance } from "../src/appearance";

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const group = { id: "g1", member_ids: ["g1"], name: "Kitchen", playback: "playing", volume: 10, queue_position: null,
  resume_position: 5, track: { title: "Ep", artist: null, uri: "u", kind: "podcast", duration_s: 60 } } as never;
const model = (total: number, calls: string[]) => ({
  total, ensure() {}, reload: async () => {},
  item: (p: number) => (p < total ? { position: p, track: { title: `t${p}` } } : undefined),
}) as never;
const actions = (calls: string[]) => ({
  resumeQueue: (g: string) => calls.push(`resume:${g}`),
  clearQueue: async (g: string) => { calls.push(`clear:${g}`); },
}) as never;

describe("your queue", () => {
  it("offers Resume and Clear, from the last track when the queue shrank; nothing when empty", () => {
    const calls: string[] = [], box = document.createElement("div");
    vi.stubGlobal("confirm", () => true);
    render(yourQueue(group, model(3, calls), actions(calls), () => {}), box);
    expect(box.textContent).toContain("Your queue");
    expect(box.textContent).toContain("t2");
    expect(box.querySelectorAll(".yr .art")).toHaveLength(1);
    for (const view of [HomeView, HouseHome]) expect(view.styles).toContain(yourQueueStyles);
    box.querySelector<HTMLElement>("[data-resume]")!.click();
    box.querySelector<HTMLElement>("[data-clear]")!.click();
    expect(calls).toEqual(["resume:g1", "clear:g1"]);
    const opened = vi.fn();
    render(yourQueue(group, model(7, calls), actions(calls), opened), box);
    const all = box.querySelector<HTMLElement>("[data-open]")!;
    expect(all.textContent).toContain("Show all (7)");
    all.click();
    expect(opened).toHaveBeenCalledTimes(1);
    render(yourQueue(group, model(3, calls), actions(calls), () => {}), box);
    render(yourQueue(group, model(0, calls), actions(calls), () => {}), box);
    expect(box.textContent?.trim()).toBe("");
  });

  it("heads the queue view, and the mini player has nothing to skip to", async () => {
    const calls: string[] = [];
    const el = document.createElement("re-queue") as QueueView;
    Object.assign(el, { inline: true, group, model: model(3, calls), actions: actions(calls) });
    const mini = Object.assign(document.createElement("re-mini-player"), { group }) as unknown as HTMLElement & { updateComplete: Promise<boolean> };
    document.body.append(el, mini);
    await el.updateComplete;
    await mini.updateComplete;
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toContain("Your queue");
    el.shadowRoot!.querySelector<HTMLElement>("[data-resume]")!.click();
    expect(calls).toEqual(["resume:g1"]);
    Object.assign(el, { model: model(0, calls) });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("h2 .count")).toBeNull();
    expect(mini.shadowRoot!.querySelector('[aria-label="Next"], [aria-label="Previous"]')).toBeNull();
  });
});

it("writes a date-only publish date as that day", () => {
  localStorage.clear();
  expect(shortDate("2026-01-02")).toBe("02/01/26");
  const all = { dmy4: "02/01/2026", mdy: "01/02/26", iso: "2026-01-02" } as const;
  for (const [dates, text] of Object.entries(all)) {
    saveAppearance({ dates: dates as keyof typeof all });
    expect(shortDate("2026-01-02")).toBe(text);
  }
  localStorage.clear();
  expect(shortDate("junk")).toBe("");
});
