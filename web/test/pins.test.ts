import { afterEach, describe, expect, it, vi } from "vitest";
import type { MusicItem, MusicProvider } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { hiddenOnHome, pinChoices, setPinned } from "../src/pins";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); });

const provider = (id: string, name: string, service_id?: number) =>
  ({ id, name, status: "connected", capabilities: [], library_kinds: [], service_id }) as MusicProvider;
const PROVIDERS = [provider("s1", "Radio One", 1), provider("apple", "Apple Music"), provider("sonos", "Sonos")];

const item = (ref: string, over: Partial<MusicItem> = {}): MusicItem => {
  const [p, kind] = ref.split(":") as [string, string];
  return { ref, kind, title: "News", subtitle: null, art_url: null, playable: kind !== "shelf",
    browsable: kind === "shelf", editable: false, provider: p, ...over };
};

describe("pinChoices", () => {
  const choices = (it: MusicItem, lists: Record<string, MusicItem[]> = {}) => pinChoices(it, PROVIDERS, lists);

  it("a station goes to Radio and to its service's section", () => {
    expect(choices(item("s1:station:a"))).toEqual(["pin_radio", "pin"]);
  });

  it("folders, and an added service's episodes and shows, go to the service's section", () => {
    expect(choices(item("s1:shelf:a"))).toEqual(["pin"]);
    expect(choices(item("s1:track:a"))).toEqual(["pin"]);
    expect(choices(item("s1:album:a", { browsable: true }))).toEqual(["pin"]);
  });

  it("songs of a music service, artists and Sonos items have no section", () => {
    expect(choices(item("apple:track:a"))).toEqual([]);
    expect(choices(item("s1:artist:a"))).toEqual([]);
    expect(choices(item("sonos:station:a"))).toEqual(["pin_radio"]);
  });

  it("offers removal from a list the item is in", () => {
    const a = item("s1:station:a");
    expect(choices(a, { radio: [a], s1: [a] })).toEqual(["unpin_radio", "unpin"]);
  });
});

const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const tick = () => new Promise((r) => setTimeout(r, 0));

async function app(lists: Record<string, MusicItem[]> = { radio: [] }, over: Record<string, unknown> = {}, canEdit = true) {
  const api = {
    providers: vi.fn(async () => PROVIDERS),
    pins: vi.fn(async () => ({ lists })),
    setPins: vi.fn(async (list: string, items: MusicItem[]) => ({ lists: { ...lists, [list]: items } })),
    homeLayout: vi.fn(async () => ({ custom: false, sections: [], options: [] })),
    ...over,
  };
  const el = document.createElement("re-app") as AppRoot;
  el.canEdit = canEdit;
  document.body.append(el);
  const store = await storeWith(household(group()));
  store.select("LR");
  el.attach(store as never, {} as never, api as never);
  const settle = async () => { await tick(); await el.updateComplete; };
  await settle();
  const more = async (detail: MusicItem) => {
    $(el, "main").dispatchEvent(new CustomEvent("more", { detail, bubbles: true, composed: true }));
    await settle();
  };
  const rows = () => $$($(el, "re-item-menu"), ".go");
  const labels = () => rows().map((b) => b.textContent!.trim());
  const pick = async (label: string) => { rows().find((b) => b.textContent!.trim() === label)!.click(); await settle(); };
  const said = () => (($(el, "re-toast") as never) as { message: string }).message;
  return { el, api, settle, more, labels, pick, said };
}

describe("setPinned", () => {
  it("serialises saves, so two quick adds both stay", async () => {
    let stored: MusicItem[] = [];
    const api = {
      pins: async () => { const lists = { radio: [...stored] }; await tick(); return { lists }; },
      setPins: async (_: string, items: MusicItem[]) => { await tick(); stored = items; return { lists: { radio: items } }; },
    };
    const a = item("s1:station:a"), b = item("s1:station:b");
    await Promise.all([setPinned(api, "radio", a, true), setPinned(api, "radio", b, true)]);
    expect(stored).toEqual([a, b]);
  });
});

describe("<re-app> pins", () => {
  it("says the list is full", async () => {
    const full = Array.from({ length: 50 }, (_, i) => item(`s1:station:${i}`));
    const { api, more, pick, said } = await app({ radio: full });
    await more(item("s1:station:new"));
    await pick("Add to Radio");
    expect(api.setPins).not.toHaveBeenCalled();
    expect(said()).toBe("That list is full (50). Remove something first.");
  });

  it("keeps the opened item's title and art when the lookup has none", async () => {
    const album = item("s1:album:x", { title: "Night Album", art_url: "https://art/x.png", browsable: true });
    const playRef = vi.fn(() => "Playing");
    const { el, settle } = await app({ radio: [] }, {
      item: vi.fn(async () => ({ ...album, title: "", art_url: null })),
      children: vi.fn(async () => ({ items: [], next: null })),
    });
    (el as unknown as { actions: unknown }).actions = { playRef };
    $(el, "main").dispatchEvent(new CustomEvent("open", { detail: album, bubbles: true, composed: true }));
    await settle(); await settle();
    const view = $(el, "re-music-detail");
    expect($(view, "h2").textContent).toBe("Night Album");
    expect($(view, ".cover img").getAttribute("src")).toContain("art");
    $(view, "button.primary").click();
    expect(playRef).toHaveBeenCalledWith("LR", expect.objectContaining({ title: "Night Album" }), "play_now", expect.any(Function));
  });

  const a = item("s1:station:a"), b = item("s1:station:b");

  it("Add to Radio appends to the list read fresh from the server", async () => {
    const { api, more, labels, pick, said } = await app({ radio: [b] });
    await more(a);
    expect(labels()).toEqual(["Play now", "Add to Radio", "Add to Radio One section"]);
    await pick("Add to Radio");
    expect(api.setPins).toHaveBeenCalledWith("radio", [b, a]);
    expect(said()).toBe("Added");
    await more(a);
    expect(labels()).toContain("Remove from Radio");
  });

  it("Add says so when a custom Home layout hides that list", async () => {
    const homeLayout = async () => ({ custom: true, sections: [{ kind: "recent", provider: "roomencore" }], options: [] });
    const { more, pick, said } = await app({ radio: [b] }, { homeLayout });
    await more(a);
    await pick("Add to Radio");
    expect(said()).toBe("Added, but this list is hidden on Home. Show it in Settings › Home");
  });

  it("Remove from a section saves the list without it", async () => {
    const { api, more, pick } = await app({ radio: [], s1: [a, b] });
    await more(a);
    await pick("Remove from Radio One section");
    expect(api.setPins).toHaveBeenCalledWith("s1", [b]);
  });

  it("a failed save says so and keeps the list", async () => {
    const { more, pick, labels, said } = await app({ radio: [] }, { setPins: vi.fn(async () => { throw new Error("no"); }) });
    await more(a);
    await pick("Add to Radio");
    expect(said()).toBe("Couldn't save that. Try again.");
    await more(a);
    expect(labels()).toContain("Add to Radio");
  });

  it("people who can't edit get no pin rows and folder rows lose their ⋯", async () => {
    const { el, more, labels } = await app({ radio: [] }, {}, false);
    await more(a);
    expect(labels()).toEqual(["Play now"]);
    expect(el.hasAttribute("view-only")).toBe(true);
  });

  it("a folder page has an Add to Home button that toggles", async () => {
    const folder = item("s1:shelf:f", { title: "Shows" });
    const { el, api, settle } = await app({ radio: [] },
      { children: vi.fn(async () => ({ items: [], next: null })) });
    $(el, "main").dispatchEvent(new CustomEvent("open", { detail: folder, bubbles: true, composed: true }));
    await settle();
    const button = () => $($(el, "re-music-detail"), "button.pin");
    expect(button().textContent!.trim()).toBe("Add to Home");
    button().click(); await settle();
    expect(api.setPins).toHaveBeenCalledWith("s1", [folder]);
    expect(button().textContent!.trim()).toBe("Remove from Home");
  });
});

describe("hiddenOnHome", () => {
  const sections = [{ kind: "pins" as const, provider: "roomencore" }, { kind: "recent" as const, provider: "s1" }];
  it("is true only when a custom layout leaves the list's section out", () => {
    expect(hiddenOnHome({ custom: true, sections }, "radio")).toBe(false);
    expect(hiddenOnHome({ custom: true, sections }, "s1")).toBe(true);
    expect(hiddenOnHome({ custom: false, sections: [] }, "s1")).toBe(false);
  });
});
