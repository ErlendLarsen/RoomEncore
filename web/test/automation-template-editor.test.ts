import { afterEach, describe, expect, it, vi } from "vitest";
import type { Catalog } from "@roomencore/client";
import "../src/views/automation-editor";
import type { AutomationEditor } from "../src/views/automation-editor";
import { TEMPLATES } from "../src/automation-templates";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;

const catalog: Catalog = {
  triggers: [{ type: "time", label: "At a time", needs_location: false, fields: [
    { name: "at", kind: "time", required: true, label: "Time" },
    { name: "weekdays", kind: "weekdays", required: false, label: "Days" }] }],
  conditions: [],
  actions: [{ type: "pause", label: "Pause", needs_location: false, fields: [{ name: "speakers", kind: "speakers", required: false, label: "Speakers" }] }],
};
const bedtime = () => TEMPLATES.find((t) => t.id === "bedtime")!.build({ speakers: [], scenes: [] });

function fakeApi() {
  return {
    automationCatalog: vi.fn(async () => catalog), favorites: vi.fn(async () => []), playlists: vi.fn(async () => []),
    createAutomation: vi.fn(async () => ({ id: "n", enabled: true, ...bedtime() })), updateAutomation: vi.fn(), deleteAutomation: vi.fn(),
    automationRuns: vi.fn(async () => []), duplicateAutomation: vi.fn(), testAutomation: vi.fn(),
  };
}

async function mount(api: ReturnType<typeof fakeApi>, template: unknown) {
  const el = document.createElement("re-automation-editor") as AutomationEditor;
  Object.assign(el, { api, speakers: [], scenes: [], automation: null, template });
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await tick(); await el.updateComplete;
  return el;
}

describe("editor with a template", () => {
  it("prefills name and steps, and saves via createAutomation", async () => {
    const api = fakeApi(), t = bedtime(), el = await mount(api, t);
    expect(($(el, "input[name=name]") as HTMLInputElement).value).toBe("Bedtime");
    expect($(el, "[data-step='triggers.0']")).not.toBeNull();
    expect($(el, "[data-step='actions.0']")).not.toBeNull();
    expect(el.shadowRoot!.textContent).toContain("New automation");
    $(el, "[data-save]").click();
    await tick();
    expect(api.createAutomation).toHaveBeenCalledWith(expect.objectContaining({ name: "Bedtime", triggers: t.triggers, actions: t.actions }));
    expect(api.updateAutomation).not.toHaveBeenCalled();
  });

  it("does not mutate the template", async () => {
    const api = fakeApi(), t = bedtime(), before = JSON.stringify(t), el = await mount(api, t);
    ($(el, "input[name=name]") as HTMLInputElement).value = "X";
    $(el, "input[name=name]").dispatchEvent(new Event("input"));
    el.shadowRoot!.querySelector<HTMLElement>("button.day")!.click(); await el.updateComplete;
    expect(JSON.stringify(t)).toBe(before);
    $(el, "[data-save]").click(); await tick();
    const sent = (api.createAutomation.mock.calls as unknown as [{ triggers: { weekdays: number[] }[] }][])[0]![0];
    expect(sent.triggers[0]!.weekdays).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("blocks Save while a picker the template left unset is empty", async () => {
    const el = await mount(fakeApi(), { ...bedtime(), triggers: [{ type: "time", at: "" }] });
    expect(($(el, "[data-save]") as HTMLButtonElement).disabled).toBe(true);
  });

  it("without a template the blank default stays", async () => {
    const el = await mount(fakeApi(), null);
    expect(($(el, "input[name=name]") as HTMLInputElement).value).toBe("");
    expect($(el, "[data-step='actions.0']")).toBeNull();
    expect($(el, "[data-step='triggers.0']")).not.toBeNull();
  });
});
