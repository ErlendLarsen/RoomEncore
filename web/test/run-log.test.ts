import { afterEach, describe, expect, it, vi } from "vitest";
import type { Run } from "@roomencore/client";
import "../src/views/run-log";
import "../src/views/automation-editor";
import type { RunLog } from "../src/views/run-log";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const rows = (el: Element) => [...el.shadowRoot!.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim());

async function mount(runs: () => Promise<Run[]>) {
  const el = document.createElement("re-run-log") as RunLog;
  el.api = { automationRuns: vi.fn(runs) };
  el.automationId = "a1";
  document.body.append(el);
  await el.updateComplete; await tick(); await el.updateComplete;
  return el;
}

describe("run log", () => {
  it("shows ran, ran with a note, skipped and failed rows", async () => {
    const el = await mount(async () => [
      { at: 1, trigger: "time", ok: true, error: null },
      { at: 2, trigger: "manual", ok: true, error: "skipped unavailable speakers: Kitchen" },
      { at: 3, trigger: "time", ok: false, error: null, skipped: "cooldown" },
      { at: 4, trigger: "time", ok: false, error: "boom" },
      { at: 5, trigger: "time", ok: false, error: null },
    ]);
    const r = rows(el);
    expect(r[0]).toMatch(/time Ran$/);
    expect(r[1]).toMatch(/manual Ran · skipped unavailable speakers: Kitchen$/);
    expect(r[2]).toMatch(/Skipped: cooldown$/);
    expect(r[3]).toMatch(/Failed: boom$/);
    expect(r[4]).toMatch(/Failed: unknown error$/);
  });

  it("shows midnight as 00, not 24", async () => {
    const at = new Date(2026, 10, 23, 0, 5).getTime() / 1000;
    expect(rows(await mount(async () => [{ at, trigger: "time", ok: true, error: null }]))[0]).toContain("00:05");
  });

  it("drops a stale response after the id changes", async () => {
    let release!: (r: Run[]) => void;
    const el = document.createElement("re-run-log") as RunLog;
    el.api = { automationRuns: vi.fn((id: string) => id === "a1"
      ? new Promise<Run[]>((r) => { release = r; })
      : Promise.resolve([{ at: 1, trigger: "b-trigger", ok: true, error: null }])) };
    el.automationId = "a1";
    document.body.append(el);
    await el.updateComplete;
    el.automationId = "b2";
    await el.updateComplete; await tick();
    release([{ at: 1, trigger: "a-trigger", ok: true, error: null }]);
    await tick(); await el.updateComplete;
    expect(rows(el)[0]).toContain("b-trigger");
  });

  it("shows only the newest 20", async () => {
    const runs = Array.from({ length: 25 }, (_, i) => ({ at: i, trigger: "time", ok: true, error: null }));
    expect(rows(await mount(async () => runs))).toHaveLength(20);
  });

  it("says so when empty", async () => {
    const el = await mount(async () => []);
    expect(el.shadowRoot!.textContent).toContain("No runs yet.");
  });

  it("says so when loading fails", async () => {
    const el = await mount(async () => { throw new Error("x"); });
    expect(el.shadowRoot!.textContent).toContain("Couldn't load the run log.");
  });

  it("is absent from the editor for a new automation", async () => {
    const ed = document.createElement("re-automation-editor") as HTMLElement & { open: boolean; updateComplete: Promise<boolean> };
    Object.assign(ed, { api: { automationCatalog: async () => ({ triggers: [], conditions: [], actions: [] }), favorites: async () => [], playlists: async () => [], automationRuns: async () => [] } });
    document.body.append(ed);
    ed.open = true;
    await ed.updateComplete; await tick(); await ed.updateComplete;
    expect(ed.shadowRoot!.querySelector("re-run-log")).toBeNull();
  });
});
