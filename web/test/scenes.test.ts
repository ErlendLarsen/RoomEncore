import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, Speaker, Scene } from "@roomencore/client";
import "../src/views/scenes-shelf";
import type { ScenesShelf } from "../src/views/scenes-shelf";
import "../src/views/scene-editor";
import type { SceneEditor } from "../src/views/scene-editor";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { group, household, storeWith } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

const tick = () => new Promise((r) => setTimeout(r, 0));
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];

const media = (id: string, title: string, kind: MediaItem["kind"]): MediaItem =>
  ({ id, title, subtitle: null, art_url: null, kind, service: "Sonos", uri: `uri:${id}`, metadata: null, queueable: kind !== "station" });
const fav = media("f1", "Morning Jazz", "favorite");
const radio = media("f2", "NRK P2", "station");
const pl = media("p1", "Dinner", "playlist");
const speaker = (id: string, name: string, volume: number): Speaker =>
  ({ id, name, model: "One", ip: "10.0.0.1", available: true, volume, muted: false, group_id: id, bass: 0, treble: 0, loudness: true, eq_supported: true });
const NO_EQ = { bass: null, treble: null, loudness: null };
const NO_EXTRAS = { crossfade: null, sleep_timer_min: null };
const speakers = [speaker("LR", "Living Room", 38), speaker("K", "Kitchen", 24)];
const scene = (over: Partial<Scene> = {}): Scene => ({
  id: "s1", name: "Dinner", speakers: [{ speaker_id: "LR", volume: 20 }], coordinator_speaker_id: "LR",
  source: pl, shuffle: false, repeat: "off", ...over,
});

/** Records every call; library calls answer, the rest resolve empty. */
function recordingApi() {
  const calls: string[] = [];
  const answers: Record<string, unknown> = { favorites: [fav, radio], playlists: [pl], createScene: scene(), updateScene: scene() };
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  const api = new Proxy({}, {
    get: (_t, name: string) => (fns[name] ??= vi.fn(async () => { calls.push(name); return answers[name]; })),
  });
  return { api, calls, fn: (n: string) => (fns[n] ??= (api as Record<string, ReturnType<typeof vi.fn>>)[n]!) };
}

async function editor(s: Scene | null, speakerList: Speaker[] = speakers) {
  const rec = recordingApi();
  const el = document.createElement("re-scene-editor") as SceneEditor;
  el.api = rec.api as never; el.scene = s; el.speakers = speakerList;
  const events: string[] = [];
  for (const n of ["close", "saved"]) el.addEventListener(n, () => events.push(n));
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await el.updateComplete;
  return { el, events, ...rec };
}

async function shelf(canEdit: boolean) {
  const el = document.createElement("re-scenes") as ScenesShelf;
  el.scenes = [scene(), scene({ id: "s2", name: "Morning" })]; el.canEdit = canEdit;
  const events: Array<[string, unknown]> = [];
  for (const n of ["play-scene", "edit-scene", "new-scene"]) el.addEventListener(n, (e) => events.push([n, (e as CustomEvent).detail]));
  document.body.append(el);
  await el.updateComplete;
  return { el, events };
}

describe("<re-scenes>", () => {
  it("tapping a scene fires play-scene; edit and new fire their own events", async () => {
    const { el, events } = await shelf(true);
    $$(el, "[data-play]")[1]!.click();
    $$(el, "[data-edit]")[0]!.click();
    $(el, "[data-new]").click();
    expect(events).toEqual([["play-scene", "s2"], ["edit-scene", "s1"], ["new-scene", null]]);
  });

  it("with canEdit=false there are no New or Edit controls", async () => {
    const { el } = await shelf(false);
    expect($$(el, "[data-play]").length).toBe(2);
    expect($$(el, "[data-edit]").length).toBe(0);
    expect($$(el, "[data-new]").length).toBe(0);
  });
});

describe("<re-scene-editor> extras", () => {
  const save = async (el: SceneEditor) => { $(el, "[data-save]").click(); await tick(); };
  const pick = async (el: SceneEditor, sel: string, value: string) => {
    const s = $(el, sel) as HTMLSelectElement;
    s.value = value; s.dispatchEvent(new Event("change"));
    await el.updateComplete;
  };

  it("a scene with nothing set saves crossfade, sleep timer and EQ as null", async () => {
    const { el, fn } = await editor(scene());
    await save(el);
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", expect.objectContaining({
      crossfade: null, sleep_timer_min: null,
      speakers: [{ speaker_id: "LR", volume: 20, bass: null, treble: null, loudness: null }],
    }));
  });

  it("round trips crossfade, a sleep timer outside the presets, and per-speaker EQ", async () => {
    const s = scene({ crossfade: true, sleep_timer_min: 75,
      speakers: [{ speaker_id: "LR", volume: 20, bass: 3, treble: -2, loudness: false }] });
    const { el, fn } = await editor(s);
    expect(($(el, "[data-crossfade]") as HTMLSelectElement).value).toBe("on");
    const sleep = $(el, "[data-sleep]") as HTMLSelectElement;
    expect(sleep.value).toBe("75");
    expect([...sleep.options].map((o) => o.textContent!.trim())).toContain("75 min");
    expect(($(el, "[data-speaker=LR] [data-eq-mode]") as HTMLSelectElement).value).toBe("set");
    await save(el);
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", expect.objectContaining({
      crossfade: true, sleep_timer_min: 75,
      speakers: [{ speaker_id: "LR", volume: 20, bass: 3, treble: -2, loudness: false }],
    }));
  });

  it("offers the presets, and saves a chosen crossfade and sleep timer", async () => {
    const { el, fn } = await editor(scene());
    const sleep = $(el, "[data-sleep]") as HTMLSelectElement;
    expect([...sleep.options].map((o) => o.textContent!.trim())).toEqual(
      ["Leave as is", "15 min", "30 min", "45 min", "60 min", "90 min", "120 min"]);
    await pick(el, "[data-crossfade]", "off");
    await pick(el, "[data-sleep]", "30");
    await save(el);
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", expect.objectContaining({ crossfade: false, sleep_timer_min: 30 }));
  });

  it("switching a speaker's EQ to Set starts at 0, 0 and loudness on, then keeps changes", async () => {
    const { el, fn } = await editor(scene());
    expect($$(el, "[data-speaker=LR] re-eq-controls").length).toBe(0);
    await pick(el, "[data-speaker=LR] [data-eq-mode]", "set");
    const c = $(el, "[data-speaker=LR] re-eq-controls");
    c.dispatchEvent(new CustomEvent("eq", { detail: { treble: 5 }, bubbles: true, composed: true }));
    await el.updateComplete;
    await save(el);
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", expect.objectContaining({
      speakers: [{ speaker_id: "LR", volume: 20, bass: 0, treble: 5, loudness: true }],
    }));
  });

  it("switching a speaker's EQ back to Leave as is saves null", async () => {
    const s = scene({ speakers: [{ speaker_id: "LR", volume: 20, bass: 1, treble: 1, loudness: true }] });
    const { el, fn } = await editor(s);
    await pick(el, "[data-speaker=LR] [data-eq-mode]", "leave");
    await save(el);
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", expect.objectContaining({
      speakers: [{ speaker_id: "LR", volume: 20, bass: null, treble: null, loudness: null }],
    }));
  });
});

describe("<re-scene-editor>", () => {
  it("builds the exact draft and calls createScene, with no volume calls from the slider", async () => {
    const { el, events, calls, fn } = await editor(null);
    const name = $(el, "input[name=name]") as HTMLInputElement;
    name.value = "Evening"; name.dispatchEvent(new Event("input"));
    for (const id of ["K", "LR"]) {
      const box = $(el, `[data-speaker=${id}] input[type=checkbox]`) as HTMLInputElement;
      box.checked = true; box.dispatchEvent(new Event("change"));
      await el.updateComplete;
    }
    const vol = $(el, "[data-speaker=LR] input[type=range]") as HTMLInputElement;
    vol.value = "30"; vol.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect(calls.sort()).toEqual(["favorites", "playlists"]); // the slider touched no speaker
    $$(el, "[data-src]").find((b) => b.textContent!.includes("Morning Jazz"))!.click();
    $(el, "[data-shuffle]").click();
    await el.updateComplete;
    $(el, "[data-save]").click();
    await tick();
    expect(fn("createScene")).toHaveBeenCalledWith({
      name: "Evening", speakers: [{ speaker_id: "K", volume: 24, ...NO_EQ }, { speaker_id: "LR", volume: 30, ...NO_EQ }],
      coordinator_speaker_id: "K", source: fav, shuffle: true, repeat: "off", ...NO_EXTRAS,
    });
    expect(events).toEqual(["saved", "close"]);
  });

  it("Save stays off until there is a name and a speaker", async () => {
    const { el } = await editor(null);
    expect(($(el, "[data-save]") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a new scene starts on Nothing, and saves with source null", async () => {
    const { el, fn } = await editor(null);
    expect($(el, "[data-src-none]").getAttribute("aria-pressed")).toBe("true");
    expect($(el, "[data-src-none]").textContent).toContain("Nothing");
    expect($$(el, "[data-empty]").length).toBe(0); // the library has items
    const name = $(el, "input[name=name]") as HTMLInputElement;
    name.value = "Quiet"; name.dispatchEvent(new Event("input"));
    const box = $(el, "[data-speaker=LR] input[type=checkbox]") as HTMLInputElement;
    box.checked = true; box.dispatchEvent(new Event("change"));
    await el.updateComplete;
    $(el, "[data-save]").click();
    await tick();
    expect(fn("createScene")).toHaveBeenCalledWith({
      name: "Quiet", speakers: [{ speaker_id: "LR", volume: 38, ...NO_EQ }], coordinator_speaker_id: "LR",
      source: null, shuffle: false, repeat: "off", ...NO_EXTRAS,
    });
  });

  it("with an empty library, Plays still offers Nothing and says how to add music", async () => {
    const el = document.createElement("re-scene-editor") as SceneEditor;
    el.api = { favorites: vi.fn(async () => []), playlists: vi.fn(async () => []) } as never;
    el.speakers = speakers;
    document.body.append(el);
    el.open = true;
    await el.updateComplete; await tick(); await el.updateComplete;
    expect($$(el, "[data-src-none]").length).toBe(1);
    expect($(el, "[data-empty]").textContent).toContain("Save favourites or playlists in Sonos to play them from a scene.");
  });

  it("shows a scene speaker that no longer exists as Missing speaker, and drops it on save", async () => {
    const s = scene({ speakers: [{ speaker_id: "GONE", volume: 10 }, { speaker_id: "LR", volume: 20 }], coordinator_speaker_id: "GONE" });
    const { el, fn } = await editor(s);
    expect($(el, "[data-missing]").textContent).toContain("Missing speaker");
    $(el, "[data-save]").click();
    await tick();
    expect(fn("updateScene")).toHaveBeenCalledWith("s1", {
      name: "Dinner", speakers: [{ speaker_id: "LR", volume: 20, ...NO_EQ }], coordinator_speaker_id: "LR",
      source: pl, shuffle: false, repeat: "off", ...NO_EXTRAS,
    });
  });

  it("Delete asks once, then deletes", async () => {
    const { el, events, fn } = await editor(scene());
    $(el, "[data-delete]").click();
    await el.updateComplete;
    expect(fn("deleteScene")).not.toHaveBeenCalled();
    expect($(el, "[data-confirm]").textContent).toContain("Delete scene?");
    $(el, "[data-confirm]").click();
    await tick();
    expect(fn("deleteScene")).toHaveBeenCalledWith("s1");
    expect(events).toEqual(["saved", "close"]);
  });

  it("a new scene has no Delete", async () => {
    const { el } = await editor(null);
    expect($$(el, "[data-delete]").length).toBe(0);
  });
});

describe("<re-app> scenes", () => {
  async function app(canEdit = true) {
    const store = await storeWith(household(group()));
    store.select("LR");
    const api = { scenes: vi.fn(async () => [scene()]), playScene: vi.fn(async () => ({ accepted: true })),
      favorites: vi.fn(async () => []), playlists: vi.fn(async () => []) };
    const el = document.createElement("re-app") as AppRoot;
    el.canEdit = canEdit;
    document.body.append(el);
    el.attach(store, null, api as never);
    await el.updateComplete; await tick(); await el.updateComplete;
    const home = $(el, "re-home");
    await (home as AppRoot).updateComplete;
    const shelfEl = $(home, "re-scenes");
    await (shelfEl as ScenesShelf).updateComplete;
    return { el, api, store, shelfEl };
  }

  it("loads scenes, plays one on tap, and refetches on scenes_changed", async () => {
    const { api, shelfEl, store } = await app();
    expect(api.scenes).toHaveBeenCalledTimes(1);
    $$(shelfEl, "[data-play]")[0]!.click();
    expect(api.playScene).toHaveBeenCalledWith("s1");
    (store as unknown as { emit(e: unknown): void }).emit({ type: "scenes_changed" });
    expect(api.scenes).toHaveBeenCalledTimes(2);
  });

  it("opens the editor from New scene", async () => {
    const { el, shelfEl } = await app();
    $(shelfEl, "[data-new]").click();
    await el.updateComplete;
    expect($(el, "re-scene-editor").hasAttribute("open")).toBe(true);
  });

  it("passes canEdit=false down to the shelf", async () => {
    const { shelfEl } = await app(false);
    expect($$(shelfEl, "[data-new]").length).toBe(0);
  });
});
