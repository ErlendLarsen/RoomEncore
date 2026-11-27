import { afterEach, describe, expect, it, vi } from "vitest";
import type { Automation, Catalog, Speaker } from "@roomencore/client";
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
      { name: "speakers", kind: "speakers", required: false, label: "Speakers" }] },
    { type: "set_volume", label: "Set volume", needs_location: false, fields: [
      { name: "speakers", kind: "speakers", required: true, label: "Speakers" },
      { name: "volume", kind: "number", required: false, label: "Volume", min: 0, max: 100 }] },
  ],
};
const speakers: Speaker[] = [{ id: "K", name: "Kitchen", model: "One", ip: "", available: true, volume: 10, muted: false, group_id: "K", bass: 0, treble: 0, loudness: true, eq_supported: true }];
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
    settings: vi.fn(async () => ({ location: null, country: null, history_enabled: true, away_mode: false })),
    setAwayMode: vi.fn(async (enabled: boolean) => ({ location: null, country: null, history_enabled: true, away_mode: enabled })),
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
    const el = await mount<AutomationsView>("re-automations", { api, speakers, scenes: [] });
    const row = $(el, "[data-automation=a1]");
    expect(row.textContent).toContain("Wake");
    expect(row.textContent).toContain("07:00 → pause");
    expect(row.textContent).toContain("boom");
  });

  it("shows the away switch from settings", async () => {
    const api = fakeApi();
    api.settings.mockResolvedValueOnce({ location: null, country: null, history_enabled: true, away_mode: true });
    const el = await mount<AutomationsView>("re-automations", { api, speakers, scenes: [] });
    expect(($(el, "input[name=away]") as HTMLInputElement).checked).toBe(true);
    expect(el.shadowRoot!.textContent).toContain("Away — automations paused");
    expect(el.shadowRoot!.textContent).toContain("Pauses all automations. Run now still works.");
  });

  it("toggles away mode", async () => {
    const api = fakeApi();
    const el = await mount<AutomationsView>("re-automations", { api, speakers, scenes: [] });
    expect(el.shadowRoot!.textContent).not.toContain("Away — automations paused");
    ($(el, "input[name=away]") as HTMLInputElement).click();
    await tick(); await el.updateComplete;
    expect(api.setAwayMode).toHaveBeenCalledWith(true);
    expect(el.shadowRoot!.textContent).toContain("Away — automations paused");
  });

  it("shows an error and re-reads when away mode fails", async () => {
    const api = fakeApi();
    api.setAwayMode.mockRejectedValueOnce(new Error("boom"));
    const el = await mount<AutomationsView>("re-automations", { api, speakers, scenes: [] });
    ($(el, "input[name=away]") as HTMLInputElement).click();
    await tick(); await tick(); await el.updateComplete;
    expect($(el, "[role=alert]").textContent).toContain("away mode");
    expect(api.settings).toHaveBeenCalledTimes(2);
  });

  it("toggles and runs", async () => {
    const api = fakeApi();
    const ran: string[] = [];
    const el = await mount<AutomationsView>("re-automations", { api, speakers, scenes: [] });
    el.addEventListener("ran", () => ran.push("x"));
    ($(el, "[data-automation=a1] input[type=checkbox]") as HTMLInputElement).click();
    $(el, "[data-automation=a1] [data-run]").click();
    await tick();
    expect(api.setAutomationEnabled).toHaveBeenCalledWith("a1", false);
    expect(api.runAutomation).toHaveBeenCalledWith("a1");
    expect(ran).toHaveLength(1);
  });

  it("asks to edit a row or make a new one", async () => {
    const el = await mount<AutomationsView>("re-automations", { api: fakeApi(), speakers, scenes: [] });
    const edits: unknown[] = [];
    el.addEventListener("edit", (e) => edits.push((e as CustomEvent).detail));
    $(el, "[data-new]").click(); await el.updateComplete;
    $(el, "[data-blank]").click(); await el.updateComplete;
    $(el, "[data-automation=a1] [data-edit]").click();
    expect(edits).toEqual([null, wake]);
  });

  it("New opens a chooser with Blank and every template; it can be dismissed", async () => {
    const el = await mount<AutomationsView>("re-automations", { api: fakeApi(), speakers, scenes: [] });
    expect($(el, "[data-chooser]")).toBeNull();
    $(el, "[data-new]").click(); await el.updateComplete;
    expect($(el, "[data-blank]")).not.toBeNull();
    expect($$(el, "[data-template]")).toHaveLength(6);
    $(el, "[data-cancel]").click(); await el.updateComplete;
    expect($(el, "[data-chooser]")).toBeNull();
    expect($(el, "[data-automation=a1]")).not.toBeNull();
  });

  it("Escape closes only the chooser, and focus moves into it and back", async () => {
    const el = await mount<AutomationsView>("re-automations", { api: fakeApi(), speakers, scenes: [] });
    const closed = vi.fn(); el.addEventListener("close", closed);
    $(el, "[data-new]").click(); await el.updateComplete; await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe($(el, "[data-blank]"));
    $(el, ".panel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await el.updateComplete; await el.updateComplete;
    expect($(el, "[data-chooser]")).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe($(el, "[data-new]"));
  });

  it("a template fires new-from-template with a draft built from speakers and closes the chooser", async () => {
    const el = await mount<AutomationsView>("re-automations", { api: fakeApi(), speakers, scenes: [] });
    const got: unknown[] = [], edits: unknown[] = [];
    el.addEventListener("new-from-template", (e) => got.push((e as CustomEvent).detail));
    el.addEventListener("edit", (e) => edits.push((e as CustomEvent).detail));
    $(el, "[data-new]").click(); await el.updateComplete;
    $(el, "[data-template=tv-on]").click(); await el.updateComplete;
    expect(edits).toEqual([]);
    expect(JSON.stringify(got)).toContain('"speaker":"K"');
    expect($(el, "[data-chooser]")).toBeNull();
  });
});

describe("automation editor", () => {
  it("builds a new automation from dropdowns and saves it", async () => {
    const api = fakeApi();
    const el = await mount<AutomationEditor>("re-automation-editor", { api, speakers, scenes: [], automation: null });
    ($(el, "input[name=name]") as HTMLInputElement).value = "Quiet";
    $(el, "input[name=name]").dispatchEvent(new Event("input"));
    const add = $(el, "[data-add=actions]") as HTMLSelectElement;
    add.value = "set_volume"; add.dispatchEvent(new Event("change"));
    await el.updateComplete;
    ($(el, "[data-step='actions.0'] [data-speaker=K] input") as HTMLInputElement).click();
    await el.updateComplete;
    $(el, "[data-save]").click();
    await tick();
    expect(api.createAutomation).toHaveBeenCalledWith({ name: "Quiet", triggers: [{ type: "time", at: "07:00" }],
      conditions: [], actions: [{ type: "set_volume", speakers: ["K"] }] });
  });

  it("changing a step's type resets its fields", async () => {
    const el = await mount<AutomationEditor>("re-automation-editor", { api: fakeApi(), speakers, scenes: [], automation: wake });
    const sel = $(el, "[data-step='triggers.0'] select[name=type]") as HTMLSelectElement;
    expect(sel.value).toBe("time");
    sel.value = "manual"; sel.dispatchEvent(new Event("change"));
    await el.updateComplete;
    expect($$(el, "[data-step='triggers.0'] input[type=time]")).toHaveLength(0);
  });

  it("shows the server's reason when a save is refused", async () => {
    const api = fakeApi();
    api.updateAutomation.mockRejectedValue(Object.assign(new Error("needs a location"), { status: 400 }));
    const el = await mount<AutomationEditor>("re-automation-editor", { api, speakers, scenes: [], automation: wake });
    $(el, "[data-save]").click();
    await tick(); await el.updateComplete;
    expect($(el, ".err").textContent).toContain("needs a location");
  });
});
