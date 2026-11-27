import { afterEach, describe, expect, it, vi } from "vitest";
import type { Automation, Catalog, Speaker, TestResult } from "@roomencore/client";
import "../src/views/automation-editor";
import type { AutomationEditor } from "../src/views/automation-editor";
import { testLine, conditionsLine } from "../src/views/test-result";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;

const catalog: Catalog = {
  triggers: [{ type: "time", label: "At a time", needs_location: false, fields: [{ name: "at", kind: "time", required: true, label: "Time" }] }],
  conditions: [],
  actions: [{ type: "pause", label: "Pause", needs_location: false, fields: [] }],
};
const speakers: Speaker[] = [];
const wake: Automation = { id: "a1", name: "Wake", enabled: true, conditions: [], triggers: [{ type: "time", at: "07:00" }], actions: [{ type: "pause" }] };
const copy: Automation = { ...wake, id: "a2", name: "Wake copy" };
const result = (p: Partial<TestResult> = {}): TestResult => ({ done: true, ok: true, error: null, conditions: [], would_run: true, ...p });

function fakeApi(r: TestResult = result()) {
  return {
    automationCatalog: vi.fn(async () => catalog), favorites: vi.fn(async () => []), playlists: vi.fn(async () => []),
    createAutomation: vi.fn(async () => wake), updateAutomation: vi.fn(async () => wake), deleteAutomation: vi.fn(async () => undefined),
    automationRuns: vi.fn(async () => []),
    duplicateAutomation: vi.fn(async () => copy), testAutomation: vi.fn(async () => r),
  };
}

async function mount(api: ReturnType<typeof fakeApi>, automation: Automation | null) {
  const el = document.createElement("re-automation-editor") as AutomationEditor;
  Object.assign(el, { api, speakers, scenes: [], automation });
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await tick(); await el.updateComplete;
  return el;
}
async function test(el: AutomationEditor) {
  $(el, "[data-test]").click();
  await tick(); await el.updateComplete;
  return $(el, "[data-test-result]")?.textContent?.replace(/\s+/g, " ").trim();
}

describe("duplicate", () => {
  it("is hidden for a new automation", async () => {
    expect($(await mount(fakeApi(), null), "[data-duplicate]")).toBeNull();
  });
  it("duplicates and fires duplicated with the copy", async () => {
    const api = fakeApi(), el = await mount(api, wake), got: unknown[] = [];
    el.addEventListener("duplicated", (e) => got.push((e as CustomEvent).detail));
    $(el, "[data-duplicate]").click();
    await tick();
    expect(api.duplicateAutomation).toHaveBeenCalledWith("a1");
    expect(got).toEqual([copy]);
  });
  it("shows an error when duplicating fails", async () => {
    const api = fakeApi(); api.duplicateAutomation.mockRejectedValue(new Error("x"));
    const el = await mount(api, wake);
    $(el, "[data-duplicate]").click();
    await tick(); await el.updateComplete;
    expect($(el, ".err").textContent).toContain("Couldn't duplicate");
  });
});

describe("test now", () => {
  it("is disabled without a valid draft", async () => {
    const el = await mount(fakeApi(), null);
    expect(($(el, "[data-test]") as HTMLButtonElement).disabled).toBe(true);
    expect($(el, "[data-test-note]").textContent).toContain("Runs the real actions.");
  });
  it("sends the draft, with the id when editing", async () => {
    const api = fakeApi(), el = await mount(api, wake);
    expect(await test(el)).toBe("Test ran.");
    expect(api.testAutomation).toHaveBeenCalledWith({ id: "a1", name: "Wake", triggers: wake.triggers, conditions: [], actions: wake.actions });
  });
  it("sends no id for a new automation", async () => {
    const api = fakeApi(), el = await mount(api, null);
    ($(el, "input[name=name]") as HTMLInputElement).value = "N";
    $(el, "input[name=name]").dispatchEvent(new Event("input"));
    const add = $(el, "[data-add=actions]") as HTMLSelectElement;
    add.value = "pause"; add.dispatchEvent(new Event("change"));
    await el.updateComplete;
    await test(el);
    expect((api.testAutomation.mock.calls as unknown[][])[0]![0]).not.toHaveProperty("id");
  });
  it("shows a request error", async () => {
    const api = fakeApi(); api.testAutomation.mockRejectedValue(new Error("boom"));
    expect(await test(await mount(api, wake))).toBe("Couldn't run the test.");
  });
  it("shows the server's 400 message", async () => {
    const api = fakeApi(); api.testAutomation.mockRejectedValue(Object.assign(new Error("needs a location"), { status: 400 }));
    expect(await test(await mount(api, wake))).toBe("needs a location");
  });
  it("clears the result when the draft is edited", async () => {
    const el = await mount(fakeApi(), wake);
    expect(await test(el)).toBe("Test ran.");
    const name = $(el, "input[name=name], input") as HTMLInputElement;
    name.value = "Wake up"; name.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect($(el, "[data-test-result]")).toBeNull();
  });
  it("shows conditions", async () => {
    const met = await test(await mount(fakeApi(result({ conditions: [{ type: "t", label: "After dark", met: true }] })), wake));
    expect(met).toBe("Test ran. Conditions met now.");
    document.body.innerHTML = "";
    const unmet = await test(await mount(fakeApi(result({ would_run: false, conditions: [
      { type: "t", label: "After dark", met: true }, { type: "u", label: "Someone home", met: false }] })), wake));
    expect(unmet).toBe("Test ran. Wouldn't run now: Someone home");
  });
});

describe("result text", () => {
  it("covers each variant", () => {
    expect(testLine(result())).toBe("Test ran.");
    expect(testLine(result({ error: "skipped unavailable speakers: Kitchen" }))).toBe("Test ran. Skipped unavailable speakers: Kitchen");
    expect(testLine(result({ ok: false, error: "boom" }))).toBe("Test failed: boom");
    expect(testLine(result({ ok: false }))).toBe("Test failed: unknown error");
    expect(testLine(result({ done: false, ok: null }))).toBe("Test still running.");
    expect(conditionsLine(result())).toBeNull();
  });
});
