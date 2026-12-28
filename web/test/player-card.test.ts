import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/player-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const calls = (sent: Array<Record<string, unknown>>) => sent.filter((m) => m.method === "POST").map((m) => [m.path, m.body]);

/** Kitchen (r2) and Study (r3) in one group, playing. */
const grouped = () => {
  const s = multiHousehold();
  s.groups.g2 = { ...s.groups.g2!, member_ids: ["r2", "r3"], name: "Kitchen + 1", volume: 40 };
  s.speakers.r3 = { ...s.speakers.r3!, group_id: "g2", volume: 55 };
  delete s.groups.g3;
  return s;
};

async function mount(cfg: Record<string, unknown> = { speaker: "Kitchen" }, state = multiHousehold()) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: state },
    "POST /api/v1/groups/g2/play": { status: 204 },
    "POST /api/v1/groups/g2/pause": { status: 204 },
    "POST /api/v1/speakers/r2/volume": { status: 204 },
  } });
  const el = document.createElement("roomencore-player") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  const view = () => el.shadowRoot!.querySelector("re-room-player") as HTMLElement & { updateComplete: Promise<boolean> };
  await view()?.updateComplete;
  const q = <T extends Element = HTMLElement>(sel: string) => view().shadowRoot!.querySelector<T & HTMLElement>(sel);
  const text = (sel: string) => q(sel)?.textContent?.replace(/\s+/g, " ").trim();
  const slide = async (slider: Element, v: number) => { slider.dispatchEvent(new CustomEvent("volume", { detail: v, bubbles: true, composed: true })); await settle(); };
  const redraw = async () => { await settle(); await view().updateComplete; };
  return { f, el, view, q, text, slide, redraw };
}

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-player", () => {
  it("alone: shows the track, and the slider sets the speaker's volume with no group line", async () => {
    const { f, q, text, slide } = await mount();
    expect(text(".tx b")).toBe(multiHousehold().groups.g2!.track!.title);
    expect(q(".grp")).toBeNull();
    await slide(q(".main re-volume")!, 33);
    expect(calls(f.sent)).toEqual([["/api/v1/speakers/r2/volume", { volume: 33 }]]);
  });

  it("grouped: names the others, and the slider still sets only this speaker, under its name", async () => {
    const { f, q, text, slide } = await mount({ speaker: "Kitchen" }, grouped());
    expect(text(".grp")).toBe("Grouped with Study");
    expect(text(".main .vol")).toBe("Kitchen 20%");
    expect(q("[data-more]")).toBeNull();
    await slide(q(".main re-volume")!, 60);
    expect(calls(f.sent)).toEqual([["/api/v1/speakers/r2/volume", { volume: 60 }]]);
  });

  it("play and previous/next control the group; paused is marked", async () => {
    const { f, q, text, redraw } = await mount();
    q("[data-play]")!.click();
    await redraw();
    expect(calls(f.sent)[0]![0]).toBe("/api/v1/groups/g2/pause");
    expect(text(".tx small")).toContain("· paused");
    expect(q("[aria-label=Previous]")).not.toBeNull();
    expect(q("[aria-label=Next]")).not.toBeNull();
  });

  it("nothing playing: stays, with the speaker's name and only the play button", async () => {
    const { q, text } = await mount({ speaker: "Study" });
    expect(text(".tx b")).toBe("Nothing playing");
    expect(text(".tx small")).toBe("Study");
    expect(q("[data-play]")).not.toBeNull();
    expect(q("[aria-label=Next]")).toBeNull();
  });

  it("TV input: says TV sound and hides the transport", async () => {
    const s = multiHousehold();
    s.groups.g2 = { ...s.groups.g2!, audio_format: { source: "tv", input_format: "Dolby Atmos", badges: [] } as never };
    const { q, text } = await mount({ speaker: "Kitchen" }, s);
    expect(text(".tx b")).toBe("TV sound");
    expect(text(".tx small")).toBe("Dolby Atmos");
    expect(q("[data-play]")).toBeNull();
    expect(q(".main re-volume")).not.toBeNull();
  });

  it("a station: says Live, with no skip buttons", async () => {
    const s = multiHousehold();
    s.groups.g2 = { ...s.groups.g2!, queue_position: null, track: { ...s.groups.g2!.track!, kind: "radio", artist: "Radio Fjord", duration_s: null } };
    const { q, text } = await mount({ speaker: "Kitchen" }, s);
    expect(text(".tx small")).toContain("· Live");
    expect(q("[aria-label=Previous]")).toBeNull();
    expect(q("[aria-label=Next]")).toBeNull();
  });

  it("tapping the title opens the now playing sheet", async () => {
    const { el, q } = await mount();
    q(".open")!.click();
    await settle();
    expect((el.shadowRoot!.querySelector("re-now-playing") as unknown as { open: boolean }).open).toBe(true);
  });

  it("is listed in the card picker", () => {
    const cards = (window as unknown as { customCards: Array<{ type: string }> }).customCards;
    expect(cards.some((c) => c.type === "roomencore-player")).toBe(true);
  });
});
