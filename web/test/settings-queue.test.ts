import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/settings-queue";
import type { SettingsQueue } from "../src/views/settings-queue";
import { loadSwipeSettings } from "../src/settings";

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); localStorage.clear(); });

async function mount() {
  const el = document.createElement("re-settings-queue") as SettingsQueue;
  document.body.append(el);
  await el.updateComplete;
  const sel = (n: string) => el.shadowRoot!.querySelector<HTMLSelectElement>(`select[name=${n}]`)!;
  return { el, right: sel("swipe-right"), left: sel("swipe-left") };
}

describe("<re-settings-queue>", () => {
  it("shows the saved choices", async () => {
    localStorage.setItem("roomencore.swipe", JSON.stringify({ swipeRight: "remove", swipeLeft: "play_next" }));
    const { right, left } = await mount();
    expect([right.value, left.value]).toEqual(["remove", "play_next"]);
  });
  it("shows the defaults", async () => {
    const { right, left, el } = await mount();
    expect([right.value, left.value]).toEqual(["play_next", "remove"]);
    expect(el.shadowRoot!.querySelector("re-row-group")!.getAttribute("data-group")).toBe("queue");
  });
  it("saves a change and keeps the other side", async () => {
    const { right } = await mount();
    right.value = "remove";
    right.dispatchEvent(new Event("change"));
    expect(loadSwipeSettings()).toEqual({ swipeRight: "remove", swipeLeft: "remove" });
  });
  it("survives storage that throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("private"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("private"); });
    const { right, left } = await mount();
    expect([right.value, left.value]).toEqual(["play_next", "remove"]);
    right.value = "remove";
    expect(() => right.dispatchEvent(new Event("change"))).not.toThrow();
  });
});
