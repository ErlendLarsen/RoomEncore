import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/settings-panel";
import type { SettingsPanel } from "../src/views/settings-panel";

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;

function fakeApi() {
  return {
    settings: vi.fn(async () => ({ location: { lat: 59.9, lon: 10.7, tz: "Europe/Oslo", source: "ha" }, country: "NO" })),
    timezones: vi.fn(async () => ["Europe/London", "Europe/Oslo", "UTC"]),
    setLocation: vi.fn(async () => ({ accepted: true })),
    setCountry: vi.fn(async () => ({ location: null, country: "NO" })),
  };
}

async function panel() {
  const api = fakeApi();
  const el = document.createElement("re-settings") as SettingsPanel;
  el.api = api as never;
  const events: string[] = [];
  for (const n of ["close", "automations"]) el.addEventListener(n, () => events.push(n));
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await el.updateComplete;
  return { el, api, events };
}

describe("settings panel", () => {
  it("shows the timezone dropdown with the current zone picked", async () => {
    const { el } = await panel();
    const sel = $(el, "select[name=tz]") as HTMLSelectElement;
    expect(sel.options.length).toBe(3);
    expect(sel.value).toBe("Europe/Oslo");
    expect($(el, "[data-source]").textContent).toContain("Home Assistant");
  });

  it("saves the device location", async () => {
    vi.stubGlobal("navigator", { ...navigator, geolocation: {
      getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 51.5, longitude: -0.1 } } as GeolocationPosition),
    } });
    const { el, api } = await panel();
    $(el, "[data-device]").click();
    await tick();
    expect(api.setLocation).toHaveBeenCalledWith(expect.objectContaining({ lat: 51.5, lon: -0.1, source: "device" }));
  });

  it("changing the timezone keeps the coordinates", async () => {
    const { el, api } = await panel();
    const sel = $(el, "select[name=tz]") as HTMLSelectElement;
    sel.value = "UTC"; sel.dispatchEvent(new Event("change"));
    await tick();
    expect(api.setLocation).toHaveBeenCalledWith({ lat: 59.9, lon: 10.7, tz: "UTC", source: "manual" });
  });

  it("opens automations", async () => {
    const { el, events } = await panel();
    $(el, "[data-automations]").click();
    expect(events).toContain("automations");
  });
});
