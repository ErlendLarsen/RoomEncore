import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@roomencore/client";
import "../src/views/station-shelf";
import type { StationShelf } from "../src/views/station-shelf";

const st = (id: string): MediaItem => ({
  id, title: `Station ${id}`, subtitle: null, art_url: null, kind: "station" as never, service: "s", uri: id, metadata: null, queueable: false,
});
const items = [st("1"), st("2")];

async function mount(groupId: string | null, list = items) {
  const el = document.createElement("re-station-shelf") as StationShelf;
  const actions = { playItem: vi.fn(() => "Playing on Kitchen") };
  el.heading = "Radio"; el.items = list; el.groupId = groupId; el.actions = actions as never;
  document.body.append(el);
  await el.updateComplete;
  const toasts: string[] = [];
  el.addEventListener("toast", (e) => toasts.push((e as CustomEvent<string>).detail));
  return { el, actions, toasts, tiles: [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.tile")] };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-station-shelf>", () => {
  it("shows the heading and every item", async () => {
    const { el, tiles } = await mount("G1");
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Radio");
    expect(tiles.map((t) => t.textContent!.trim())).toEqual(["Station 1", "Station 2"]);
  });

  it("plays a station now", async () => {
    const { el, actions, toasts, tiles } = await mount("G1");
    tiles[0]!.click();
    expect(actions.playItem).toHaveBeenCalledWith("G1", items[0], "play_now", expect.any(Function));
    expect(toasts).toEqual(["Playing on Kitchen"]);
    expect(el.shadowRoot!.textContent).not.toMatch(/add to queue/i);
  });

  it("asks for a speaker first", async () => {
    const { actions, toasts, tiles } = await mount(null);
    tiles[0]!.click();
    expect(actions.playItem).not.toHaveBeenCalled();
    expect(toasts).toEqual(["Choose a speaker first"]);
  });

  it("renders nothing for an empty list", async () => {
    const { el } = await mount("G1", []);
    expect(el.shadowRoot!.querySelector("h2")).toBeNull();
  });

  it("the error callback toasts a failure", async () => {
    const { actions, toasts, tiles } = await mount("G1");
    tiles[0]!.click();
    const fail = (actions.playItem.mock.calls[0] as unknown as [string, MediaItem, string, () => void])[3];
    fail();
    expect(toasts.at(-1)).toBe("Couldn't play that. Try again.");
  });
});
