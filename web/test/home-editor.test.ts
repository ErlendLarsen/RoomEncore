import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/home-editor";
import type { HomeEditor } from "../src/views/home-editor";
import type { HomeLayout, HomeSection } from "@roomencore/client";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];

const OPTIONS = [
  { kind: "recent", provider: "roomencore", provider_name: "Play history", status: "connected" },
  { kind: "suggestions", provider: "roomencore", provider_name: "Play history", status: "connected" },
  { kind: "recent", provider: "apple", provider_name: "Apple Music", status: "connected" },
  { kind: "recent", provider: "spotify", provider_name: "Spotify", status: "not_connected" },
  { kind: "favourites", provider: "sonos", provider_name: "Sonos", status: "connected" },
] as HomeLayout["options"];

function layout(sections: HomeSection[], custom = true): HomeLayout { return { sections, custom, options: OPTIONS }; }

async function editor(start = layout([{ kind: "suggestions", provider: "roomencore" },
  { kind: "recent", provider: "apple" }], false)) {
  const api = {
    homeLayout: vi.fn(async () => start),
    setHomeLayout: vi.fn(async (s: HomeSection[]) => layout(s)),
    resetHomeLayout: vi.fn(async () => start),
  };
  const el = document.createElement("re-home-editor") as HomeEditor;
  el.api = api;
  document.body.append(el);
  await el.refresh(); await el.updateComplete;
  return { el, api };
}

const settle = async (el: HomeEditor) => { await tick(); await el.updateComplete; };

describe("home editor", () => {
  it("lists the shown sections in order with their provider", async () => {
    const { el } = await editor();
    const rows = $$(el, "[data-section]");
    expect(rows.map((r) => r.querySelector(".kind")!.textContent)).toEqual(["Suggestions", "Recently played"]);
    const sel = rows[1]!.querySelector("select") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(["roomencore", "apple", "spotify"]);
    expect(sel.value).toBe("apple");
    expect(sel.options[2]!.textContent).toContain("not connected");
    expect(el.shadowRoot!.querySelector("[data-reset]")).toBeNull();
  });

  it("moves a section up and saves at once", async () => {
    const { el, api } = await editor();
    ($$(el, "[data-up]")[1] as HTMLButtonElement).click();
    await settle(el);
    expect(api.setHomeLayout).toHaveBeenCalledWith([{ kind: "recent", provider: "apple" },
      { kind: "suggestions", provider: "roomencore" }]);
    expect(($$(el, "[data-up]")[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it("switches a section's provider", async () => {
    const { el, api } = await editor();
    const sel = $$(el, "[data-section] select")[1] as HTMLSelectElement;
    sel.value = "roomencore"; sel.dispatchEvent(new Event("change"));
    await settle(el);
    expect(api.setHomeLayout).toHaveBeenCalledWith([{ kind: "suggestions", provider: "roomencore" },
      { kind: "recent", provider: "roomencore" }]);
  });

  it("hides a section and adds a hidden one back", async () => {
    const { el, api } = await editor();
    ($$(el, "[data-hide]")[0] as HTMLButtonElement).click();
    await settle(el);
    expect(api.setHomeLayout).toHaveBeenLastCalledWith([{ kind: "recent", provider: "apple" }]);
    const add = $(el, "select[name=add]") as HTMLSelectElement;
    expect([...add.options].slice(1).map((o) => o.value)).toEqual(
      ["recent/roomencore", "suggestions/roomencore", "recent/spotify", "favourites/sonos"]);
    add.value = "favourites/sonos"; add.dispatchEvent(new Event("change"));
    await settle(el);
    expect(api.setHomeLayout).toHaveBeenLastCalledWith([{ kind: "recent", provider: "apple" },
      { kind: "favourites", provider: "sonos" }]);
  });

  it("resets a custom layout", async () => {
    const { el, api } = await editor(layout([{ kind: "recent", provider: "apple" }]));
    $(el, "[data-reset]").click();
    await settle(el);
    expect(api.resetHomeLayout).toHaveBeenCalledTimes(1);
  });

  it("shows an error and reloads when saving fails", async () => {
    const { el, api } = await editor();
    api.setHomeLayout.mockRejectedValueOnce(new Error("boom"));
    ($$(el, "[data-hide]")[0] as HTMLButtonElement).click();
    await settle(el); await settle(el);
    expect($(el, "[role=alert]").textContent).toContain("Couldn't save Home");
    expect($$(el, "[data-section]").length).toBe(2);
  });

  it("is read-only when settings can't be edited", async () => {
    const { el } = await editor();
    el.canEdit = false; await el.updateComplete;
    expect($$(el, "button, select").every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });
});
