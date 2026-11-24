import { afterEach, describe, expect, it, vi } from "vitest";
import type { Automation, Catalog, Room } from "@roomencore/client";
import "../src/views/automations-view";
import "../src/views/automation-editor";
import type { AutomationsView } from "../src/views/automations-view";
import type { AutomationEditor } from "../src/views/automation-editor";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];

const catalog: Catalog = {
  triggers: [
    { type: "time", label: "At a time", needs_location: false, fields: [
      { name: "at", kind: "time", required: true, label: "Time" },
      { name: "weekdays", kind: "weekdays", required: false, label: "Days" }] },
    { type: "manual", label: "By hand", needs_location: false, fields: [] },
  ],
  conditions: [],
  actions: [
    { type: "pause", label: "Pause", needs_location: false, fields: [
      { name: "rooms", kind: "rooms", required: false, label: "Rooms" }] },
    { type: "set_volume", label: "Set volume", needs_location: false, fields: [
      { name: "rooms", kind: "rooms", required: true, label: "Rooms" },
      { name: "volume", kind: "number", required: false, label: "Volume", min: 0, max: 100 }] },
  ],
};
const rooms: Room[] = [{ id: "K", name: "Kitchen", model: "One", ip: "", available: true, volume: 10, muted: false, group_id: "K", bass: 0, treble: 0, loudness: true, eq_supported: true }];
const wake: Automation = { id: "a1", name: "Wake", enabled: true, conditions: [],
  triggers: [{ type: "time", at: "07:00", weekdays: [] }], actions: [{ type: "pause" }],
  last_run: { at: 1, trigger: "time", ok: false, error: "boom" } };

function fakeApi() {
  return {
    automations: vi.fn(async () => [wake]),
    automationCatalog: vi.fn(async () => catalog),
    setAutomationEnabled: vi.fn(async () => ({ ...wake, enabled: false })),
    runAutomation: vi.fn(async () => ({ accepted: true })),
    createAutomation: vi.fn(async () => wake),
    updateAutomation: vi.fn(async () => wake),
    deleteAutomation: vi.fn(async () => undefined),
    favorites: vi.fn(async () => []),
    playlists: vi.fn(async () => []),
  };
}

async function mount<T extends HTMLElement & { open: boolean; updateComplete: Promise<boolean> }>(tag: string, props: Record<string, unknown>) {
  const el = document.createElement(tag) as T & Record<string, unknown>;
  Object.assign(el, props);
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await tick(); await el.updateComplete;
  return el;
}

describe("automations list", () => {
  it("lists automations with a summary and the last failure", async () => {
    const api = fakeApi();
    const el = await mount<AutomationsView>("re-automations", { api, rooms, scenes: [] });
    const row = $(el, "[data-automation=a1]");
    expect(row.textContent).toContain("Wake");
    expect(row.textContent).toContain("07:00 → pause");
    expect(row.textContent).toContain("boom");
  });

  it("toggles and runs", async () => {
    const api = fakeApi();
    const ran: string[] = [];
    const el = await mount<AutomationsView>("re-automations", { api, rooms, scenes: [] });
    el.addEventListener("ran", () => ran.push("x"));
    ($(el, "[data-automation=a1] input[type=checkbox]") as HTMLInputElement).click();
    $(el, "[data-automation=a1] [data-run]").click();
    await tick();
    expect(api.setAutomationEnabled).toHaveBeenCalledWith("a1", false);
    expect(api.runAutomation).toHaveBeenCalledWith("a1");
    expect(ran).toHaveLength(1);
  });

  it("asks to edit a row or make a new one", async () => {
    const el = await mount<AutomationsView>("re-automations", { api: fakeApi(), rooms, scenes: [] });
    const edits: unknown[] = [];
    el.addEventListener("edit", (e) => edits.push((e as CustomEvent).detail));
    $(el, "[data-new]").click();
    $(el, "[data-automation=a1] [data-edit]").click();
    expect(edits).toEqual([null, wake]);
  });
});

describe("automation editor", () => {
  it("builds a new automation from dropdowns and saves it", async () => {
    const api = fakeApi();
    const el = await mount<AutomationEditor>("re-automation-editor", { api, rooms, scenes: [], automation: null });
    ($(el, "input[name=name]") as HTMLInputElement).value = "Quiet";
    $(el, "input[name=name]").dispatchEvent(new Event("input"));
    const add = $(el, "[data-add=actions]") as HTMLSelectElement;
    add.value = "set_volume"; add.dispatchEvent(new Event("change"));
    await el.updateComplete;
    ($(el, "[data-step='actions.0'] [data-room=K] input") as HTMLInputElement).click();
    await el.updateComplete;
    $(el, "[data-save]").click();
    await tick();
    expect(api.createAutomation).toHaveBeenCalledWith({ name: "Quiet", triggers: [{ type: "time", at: "07:00" }],
      conditions: [], actions: [{ type: "set_volume", rooms: ["K"] }] });
  });

  it("changing a step's type resets its fields", async () => {
    const el = await mount<AutomationEditor>("re-automation-editor", { api: fakeApi(), rooms, scenes: [], automation: wake });
    const sel = $(el, "[data-step='triggers.0'] select[name=type]") as HTMLSelectElement;
    expect(sel.value).toBe("time");
    sel.value = "manual"; sel.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect($$(el, "[data-step='triggers.0'] input[type=time]")).toHaveLength(0);
  });

  it("shows the server's reason when a save is refused", async () => {
    const api = fakeApi();
    api.updateAutomation.mockRejectedValue(Object.assign(new Error("needs a location"), { status: 400 }));
    const el = await mount<AutomationEditor>("re-automation-editor", { api, rooms, scenes: [], automation: wake });
    $(el, "[data-save]").click();
    await tick(); await el.updateComplete;
    expect($(el, ".err").textContent).toContain("needs a location");
  });
});
