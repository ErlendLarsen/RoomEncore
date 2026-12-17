import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@roomencore/client";
import "../src/views/settings-panel";
import { APPEARANCE_KEY, loadAppearance, saveAppearance } from "../src/appearance";
import type { SettingsPanel } from "../src/views/settings-panel";

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;

function fakeApi() {
  return {
    settings: vi.fn(async () => ({ location: { lat: 59.9, lon: 10.7, tz: "Europe/Oslo", source: "ha" }, country: "no", history_enabled: true })),
    timezones: vi.fn(async () => ["Europe/London", "Europe/Oslo", "UTC"]),
    setLocation: vi.fn(async () => ({ accepted: true })),
    setCountry: vi.fn(async (country: string | null) => ({ location: null, country, history_enabled: true })),
    setHistoryEnabled: vi.fn(async (enabled: boolean) => ({ location: null, country: "NO", history_enabled: enabled })),
    clearHistory: vi.fn(async () => undefined),
    setTidyQueue: vi.fn(async (enabled: boolean) => ({ location: null, country: "NO", history_enabled: true, tidy_queue: enabled })),
    setPublicUrl: vi.fn(async (url: string | null) => ({ location: null, country: "NO", history_enabled: true, public_url: url })),
    homeLayout: vi.fn(async () => ({ sections: [{ kind: "recent", provider: "roomencore" }], custom: false,
      options: [{ kind: "recent", provider: "roomencore", provider_name: "Play history", status: "connected" }] })),
    setHomeLayout: vi.fn(),
    resetHomeLayout: vi.fn(),
    health: vi.fn(async () => ({ status: "ok", version: "0.12.0" })),
  };
}

async function panel({ house = false, wide = false } = {}) {
  const api = fakeApi();
  const el = document.createElement("re-settings") as SettingsPanel;
  el.api = api as never;
  el.house = house; el.wide = wide;
  const events: string[] = [];
  for (const n of ["close", "automations", "party", "pair-phone", "appearance-change", "side-change"]) el.addEventListener(n, () => events.push(n));
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await el.updateComplete;
  return { el, api, events };
}

describe("settings panel", () => {
  it("shows Appearance → Background with Artwork picked by default", async () => {
    const { el } = await panel();
    expect(el.shadowRoot!.querySelector<HTMLElement & { heading: string }>("re-row-group")!.heading).toBe("Appearance");
    expect($(el, '[data-background="artwork"]').getAttribute("aria-pressed")).toBe("true");
    expect($(el, '[data-background="plain"]').getAttribute("aria-pressed")).toBe("false");
  });

  it("picking Plain saves it and tells the app", async () => {
    const { el, events } = await panel();
    $(el, '[data-background="plain"]').click();
    await el.updateComplete;
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({ background: "plain", side: "favourites", queue: false, dates: "dmy" });
    expect(events).toContain("appearance-change");
    expect($(el, '[data-background="plain"]').getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps unknown appearance keys when saving", async () => {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ background: "artwork", density: "tight" }));
    const { el } = await panel();
    $(el, '[data-background="plain"]').click();
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY)!)).toEqual({ background: "plain", side: "favourites", density: "tight", queue: false, dates: "dmy" });
  });

  it("side column row on wide", async () => {
    saveAppearance({ background: "plain" });
    const { el, events } = await panel({ wide: true });
    expect($(el, '[data-side="favourites"]').getAttribute("aria-pressed")).toBe("true");
    $(el, '[data-side="radio"]').click();
    await el.updateComplete;
    expect(events).toContain("side-change");
    expect(loadAppearance()).toMatchObject({ side: "radio", background: "plain" });
    expect($(el, '[data-side="radio"]').getAttribute("aria-pressed")).toBe("true");
  });

  it("no side column row off wide", async () => {
    const { el } = await panel();
    expect(el.shadowRoot!.querySelector("[data-side]")).toBeNull();
  });

  it("no side column row in the HA panel", async () => {
    const { el } = await panel({ house: true, wide: true });
    expect(el.shadowRoot!.querySelector("[data-side]")).toBeNull();
  });

  it("still switches for the session when storage throws", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("private"); });
    const { el, events } = await panel();
    $(el, '[data-background="plain"]').click();
    await el.updateComplete;
    expect(events).toContain("appearance-change");
  });

  it("hides Appearance in the HA panel", async () => {
    const { el } = await panel({ house: true });
    expect(el.shadowRoot!.querySelector("[data-background]")).toBeNull();
  });

  it("embeds the Home editor and refreshes it with the panel", async () => {
    const { el, api } = await panel();
    const home = $(el, "re-home-editor");
    expect(home).not.toBeNull();
    await (home as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(home.shadowRoot!.querySelectorAll("[data-section]").length).toBe(1);
    const before = api.homeLayout.mock.calls.length;
    await el.refresh();
    expect(api.homeLayout.mock.calls.length).toBe(before + 1);
  });

  it("shows the timezone dropdown with the current zone picked", async () => {
    const { el } = await panel();
    const sel = $(el, "select[name=tz]") as HTMLSelectElement;
    expect(sel.options.length).toBe(3);
    expect(sel.value).toBe("Europe/Oslo");
    expect(($(el, "[data-source]") as unknown as { value: string }).value).toContain("Home Assistant");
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
  it("opens Add a phone", async () => {
    const { el, events } = await panel();
    $(el, "[data-pair-phone]").click();
    expect(events).toContain("pair-phone");
  });

  it("hides Add a phone when pairing is off (the HA card)", async () => {
    const { el } = await panel();
    el.pairing = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-pair-phone]")).toBeNull();
  });

  it("opens party mode", async () => {
    const { el, events } = await panel();
    $(el, "[data-party]").click();
    expect(events).toContain("party");
  });
  it("toggles remembering history", async () => {
    const { el, api } = await panel();
    const sw = $(el, "input[name=history]") as HTMLInputElement;
    expect(sw.checked).toBe(true);
    sw.checked = false; sw.dispatchEvent(new Event("change"));
    await tick();
    expect(api.setHistoryEnabled).toHaveBeenCalledWith(false);
  });

  it("turns removing played songs off and on", async () => {
    const { el, api } = await panel();
    const sw = $(el, "input[name=tidy]") as HTMLInputElement;
    expect(sw.checked).toBe(true);
    sw.checked = false;
    sw.dispatchEvent(new Event("change"));
    await tick();
    expect(api.setTidyQueue).toHaveBeenCalledWith(false);
    el.canEdit = false; await el.updateComplete;
    expect(($(el, "input[name=tidy]") as HTMLInputElement).disabled).toBe(true);
  });

  it("clears history only after confirming", async () => {
    const { el, api } = await panel();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    $(el, "[data-clear-history]").click();
    await tick();
    expect(confirm).toHaveBeenCalledWith("Clear all play history? This can't be undone.");
    expect(api.clearHistory).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    $(el, "[data-clear-history]").click();
    await tick();
    expect(api.clearHistory).toHaveBeenCalledTimes(1);
  });

  it("disables the history controls when settings can't be edited", async () => {
    const { el } = await panel();
    el.canEdit = false; await el.updateComplete;
    expect(($(el, "input[name=history]") as HTMLInputElement).disabled).toBe(true);
    expect(($(el, "[data-clear-history]") as HTMLButtonElement).disabled).toBe(true);
  });
  it("puts the history switch back when the change fails", async () => {
    const { el, api } = await panel();
    api.setHistoryEnabled.mockRejectedValueOnce(new Error("boom"));
    const sw = $(el, "input[name=history]") as HTMLInputElement;
    sw.checked = false; sw.dispatchEvent(new Event("change"));
    await tick(); await el.updateComplete; await tick(); await el.updateComplete;
    expect(($(el, "input[name=history]") as HTMLInputElement).checked).toBe(true);
    expect($(el, "[role=alert]").textContent).toContain("Couldn't change play history");
  });

  // The Queue group lives inside <re-settings-queue>, so count that element as the "Queue" group.
  const groups = (el: Element) => [...el.shadowRoot!.querySelectorAll("re-row-group, re-settings-queue, re-settings-about")]
    .map((g) => Object.assign(g, { heading: g.localName === "re-settings-queue" ? "Queue" : g.localName === "re-settings-about" ? "About" : (g as unknown as { heading: string }).heading })) as unknown as { heading: string }[];

  it("groups appear in order", async () => {
    const { el } = await panel();
    expect(groups(el).map((g) => g.heading)).toEqual(["Appearance", "Home", "Location", "Country", "Dates", "Play history", "Queue", "Played songs", "Party", "Address for QR codes", "Phones", "Automations", "About"]);
  });

  it("contains the queue group after Play history", async () => {
    const { el } = await panel();
    const names = groups(el).map((g) => g.heading);
    expect(names.indexOf("Queue")).toBe(names.indexOf("Play history") + 1);
    expect($(el, "re-settings-queue").shadowRoot!.querySelector("[data-group=queue]")).not.toBeNull();
  });

  it("no Phones group when pairing is off", async () => {
    const { el } = await panel();
    el.pairing = false; await el.updateComplete;
    expect(groups(el).map((g) => g.heading)).not.toContain("Phones");
  });

  it("the Home editor sits in the Home group", async () => {
    const { el } = await panel();
    expect($(el, "re-home-editor").parentElement).toBe($(el, "[data-group=home]"));
  });

  it("shows not set", async () => {
    const { el, api } = await panel();
    api.settings.mockResolvedValue({ location: null, country: "NO", history_enabled: true } as never);
    await el.refresh(); await el.updateComplete;
    const coords = [...el.shadowRoot!.querySelectorAll("re-row")].find((r) => (r as unknown as { label: string }).label === "Coordinates")!;
    expect((coords as unknown as { value: string }).value).toBe("Not set");
    expect(($(el, "select[name=tz]") as HTMLSelectElement).disabled).toBe(true);
  });

  it("the body scrolls inside the panel and its header stays put", async () => {
    const css = (customElements.get("re-settings") as unknown as { styles: { cssText: string }[] }).styles
      .map((s) => s.cssText).join("");
    expect(css).toMatch(/\.panel \{[^}]*overflow: hidden/);
    expect(css).toMatch(/\.panel \{[^}]*max-height/);
    expect(css).toMatch(/\.body \{[^}]*overflow-y: auto/);
    expect(css).toMatch(/\.head \{[^}]*flex: none/);
  });

  it("device location row only for editors", async () => {
    const { el } = await panel();
    el.canEdit = false; await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-device]")).toBeNull();
  });

  it("showGroup scrolls to a group", async () => {
    const { el } = await panel();
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy;
    await el.showGroup("home");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.instances[0]).toBe($(el, "[data-group=home]"));
    await el.showGroup("nope");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("puts Background in the Appearance group", async () => {
    const { el } = await panel();
    const g = groups(el)[0]! as unknown as HTMLElement & { heading: string };
    expect(g.heading).toBe("Appearance");
    const rows = g.querySelectorAll("re-row");
    expect(rows.length).toBe(1);
    expect((rows[0] as unknown as { label: string }).label).toBe("Background");
    expect(rows[0]!.querySelectorAll("[data-background]").length).toBe(2);
  });

  it("no Appearance group in the HA panel", async () => {
    const { el } = await panel({ house: true });
    expect(el.shadowRoot!.querySelector("[data-group=appearance]")).toBeNull();
  });
});

describe("settings public address", () => {
  const save = async (el: SettingsPanel, value: string) => {
    ($(el, "input[name=public_url]") as HTMLInputElement).value = value;
    $(el, "form.public").dispatchEvent(new Event("submit", { cancelable: true }));
    await tick(); await el.updateComplete;
  };

  it("saves the address links and QR codes start with, and clears it when empty", async () => {
    const { el, api } = await panel();
    await save(el, " http://192.168.1.5:8584 ");
    expect(api.setPublicUrl).toHaveBeenLastCalledWith("http://192.168.1.5:8584");
    await save(el, "");
    expect(api.setPublicUrl).toHaveBeenLastCalledWith(null);
  });

  it.each([
    ["the server's detail", new ApiError(422, "invalid_request", "url must not have a path, query or fragment"),
      "url must not have a path, query or fragment"],
    ["the fixed message without a detail", new ApiError(500, "http_error"), "Couldn't save the address"],
    ["that the server can't be reached", new TypeError("Failed to fetch"), "Couldn't reach RoomEncore."],
  ])("shows %s when saving fails", async (_name, error, shown) => {
    const { el, api } = await panel();
    api.setPublicUrl.mockRejectedValueOnce(error);
    await save(el, "http://x");
    expect(el.shadowRoot!.querySelector("[role=alert]")!.textContent).toContain(shown);
  });
});

describe("settings country", () => {
  const select = (el: Element) => $(el, "select[name=country]") as HTMLSelectElement;
  const shown = (el: Element) => select(el).selectedOptions[0]!.textContent!.trim();
  const pick = async (el: SettingsPanel, value: string) => {
    select(el).value = value; select(el).dispatchEvent(new Event("change"));
    await tick(); await el.updateComplete;
  };
  const load = async (country: string | null) => {
    const p = await panel();
    p.api.settings.mockResolvedValue({ location: null, country, history_enabled: true } as never);
    await p.el.refresh(); await p.el.updateComplete;
    return p;
  };

  it("shows Automatic when no country is set", async () => {
    const { el } = await load(null);
    expect(shown(el)).toBe("Automatic");
  });

  it("shows the country by name, sorted", async () => {
    const { el } = await load("no");
    expect(shown(el)).toBe("Norway");
    const names = [...select(el).options].slice(1).map((o) => o.textContent!.trim());
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(names.length).toBeGreaterThan(150);
  });

  it("saves the picked code, and null for Automatic", async () => {
    const { el, api } = await load("no");
    await pick(el, "se");
    expect(api.setCountry).toHaveBeenLastCalledWith("se");
    expect(shown(el)).toBe("Sweden");
    await pick(el, "");
    expect(api.setCountry).toHaveBeenLastCalledWith(null);
    expect(shown(el)).toBe("Automatic");
  });

  it("keeps a saved code that is not in the list", async () => {
    const { el } = await load("aq");
    expect(select(el).value).toBe("aq");
    expect(shown(el)).toBe("Antarctica");
  });

  it("goes back to the saved country when saving fails", async () => {
    const { el, api } = await load("no");
    api.setCountry.mockRejectedValueOnce(new Error("boom"));
    await pick(el, "se");
    await tick(); await el.updateComplete;
    expect(select(el).value).toBe("no");
    expect(el.shadowRoot!.querySelector("[role=alert]")!.textContent).toContain("Couldn't change the country");
  });

  it("is disabled when settings can't be edited", async () => {
    const { el } = await panel();
    el.canEdit = false; await el.updateComplete;
    expect(select(el).disabled).toBe(true);
  });
});
