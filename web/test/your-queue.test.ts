import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import "../src/views/queue-view";
import "../src/views/mini-player";
import type { QueueView } from "../src/views/queue-view";
import { yourQueue } from "../src/views/your-queue";
import { shortDate } from "../src/progress";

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
    box.querySelector<HTMLElement>("[data-resume]")!.click();
    box.querySelector<HTMLElement>("[data-clear]")!.click();
    expect(calls).toEqual(["resume:g1", "clear:g1"]);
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
    expect(mini.shadowRoot!.querySelector('[aria-label="Next"], [aria-label="Previous"]')).toBeNull();
  });
});

it("writes a date-only publish date as that day", () => {
  expect(shortDate("2026-01-02")).toBe(new Intl.DateTimeFormat(undefined, { dateStyle: "short" }).format(new Date(2026, 0, 2)));
  expect(shortDate("junk")).toBe("");
});
