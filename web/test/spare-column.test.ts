import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@roomencore/client";
import "../src/views/spare-column";
import type { SpareColumn } from "../src/views/spare-column";
import { group } from "./fixtures";

afterEach(() => { document.body.innerHTML = ""; });

const item = (id: string): MediaItem => ({
  id, title: `T ${id}`, subtitle: null, art_url: null, kind: "favorite", service: "Sonos", uri: `u:${id}`, metadata: null, queueable: true,
});

async function column(items: MediaItem[], withGroup = true) {
  const playItem = vi.fn(() => "Playing now");
  const el = document.createElement("re-spare-column") as SpareColumn;
  el.heading = "Favourites"; el.items = items;
  el.group = withGroup ? group() : null;
  el.actions = { playItem } as never;
  const toasts: string[] = [];
  el.addEventListener("toast", (e) => toasts.push((e as CustomEvent<string>).detail));
  document.body.append(el);
  await el.updateComplete;
  return { el, playItem, toasts };
}

describe("re-spare-column", () => {
  it("shows the heading and rows in order", async () => {
    const { el } = await column([item("a"), item("b")]);
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Favourites");
    const rows = [...el.shadowRoot!.querySelectorAll("re-media-row")] as unknown as { item: MediaItem }[];
    expect(rows.map((r) => r.item.id)).toEqual(["a", "b"]);
  });
  it("play plays now in the group", async () => {
    const { el, playItem, toasts } = await column([item("a")]);
    el.shadowRoot!.querySelector("re-media-row")!.dispatchEvent(new CustomEvent("play", { detail: item("a"), bubbles: true }));
    expect(playItem).toHaveBeenCalledWith("LR", item("a"), "play_now", expect.any(Function));
    expect(toasts).toEqual(["Playing now"]);
  });
  it("no speaker", async () => {
    const { el, playItem, toasts } = await column([item("a")], false);
    el.shadowRoot!.querySelector("re-media-row")!.dispatchEvent(new CustomEvent("play", { detail: item("a"), bubbles: true }));
    expect(toasts).toEqual(["Choose a speaker first"]);
    expect(playItem).not.toHaveBeenCalled();
  });
  it("empty draws nothing", async () => {
    const { el } = await column([]);
    expect(el.shadowRoot!.querySelector("h2")).toBeNull();
    expect(el.shadowRoot!.querySelector("re-media-row")).toBeNull();
  });
});
