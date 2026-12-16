import { afterEach, describe, expect, it } from "vitest";
import type { Track } from "@roomencore/client";
import "../src/views/now-playing";
import "../src/views/mini-player";
import "../src/views/media-row";
import type { MediaRow } from "../src/views/media-row";
import type { MiniPlayer } from "../src/views/mini-player";
import type { NowPlaying } from "../src/views/now-playing";
import { shownTrack } from "../src/views/bits";
import { group } from "./fixtures";

afterEach(() => { document.body.replaceChildren(); });

const track = (over: Partial<Track>): Track => ({ ...group().track!, album: null, ...over });
const radio = track({ kind: "radio", source: "Radio One", title: "Song", artist: "Band" });
const podcast = track({ kind: "podcast", source: "The Show", title: "Episode 1", artist: null });

describe("radio and podcast", () => {
  it("names the station, with the song beside it", () => {
    expect(shownTrack(null, radio)).toMatchObject({ title: "Radio One", artist: "Band – Song" });
    expect(shownTrack(null, { ...radio, title: "", artist: null })).toMatchObject({ title: "Radio One", artist: null });
    expect(shownTrack(null, { ...radio, source: null, title: "", artist: null })!.title).toBe("Radio");
  });
  it("shows the show name under an episode", () => {
    expect(shownTrack(null, podcast)).toMatchObject({ title: "Episode 1", artist: "The Show" });
  });
  it("leaves music alone", () => {
    const music = group().track!;
    expect(shownTrack(null, music)).toBe(music);
  });

  it.each([radio, podcast])("shows the mini player's $kind", async (t) => {
    const el = document.createElement("re-mini-player") as MiniPlayer;
    el.group = group({ track: t });
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".t b")!.textContent).toBe(shownTrack(null, t)!.title);
  });

  it.each([radio, podcast])("has no neighbouring covers or swipe for $kind", async (t) => {
    const calls: string[] = [];
    const el = document.createElement("re-now-playing") as NowPlaying;
    el.group = group({ queue_position: 1, track: t });
    el.queue = { groupId: "LR", ensure() {}, item: (p: number) => ({ position: p, track: t }) } as never;
    el.actions = { next: () => calls.push("next"), previous: () => calls.push("prev") } as never;
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-slot=prev]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-slot=next]")).toBeNull();
    const rail = el.shadowRoot!.querySelector<HTMLElement>("[data-rail]")!;
    for (const [type, x] of [["pointerdown", 200], ["pointermove", 60], ["pointerup", 60]] as const)
      rail.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 100, pointerId: 1, bubbles: true }));
    expect(calls).toEqual([]);
  });

  it("shows duration and summary in a list row", async () => {
    const el = document.createElement("re-media-row") as MediaRow;
    el.item = { ref: "s1:track:e", kind: "track", title: "Episode 1", subtitle: "The Show", duration_s: 1800,
      description: "About it.", playable: true, browsable: false, editable: false, provider: "s1" };
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".t .muted")!.textContent).toBe("The Show · 30:00");
    expect(el.shadowRoot!.querySelector(".desc")!.textContent).toBe("About it.");
  });
});
