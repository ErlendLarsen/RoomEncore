import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/volume-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const calls = (sent: Array<Record<string, unknown>>) => sent.filter((m) => m.method !== "GET" && m.method).map((m) => [`${m.method} ${m.path}`, m.body]);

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
    "PUT /api/v1/groups": { status: 200, body: { group_id: "g2" } },
    "POST /api/v1/groups/g2/volume": { status: 204 },
    "POST /api/v1/speakers/r3/volume": { status: 204 },
  } });
  const el = document.createElement("roomencore-volume") as RoomEncoreCardBase;
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".spk")];
  const row = (name: string) => rows().find((r) => r.querySelector("b")!.textContent === name)!;
  const inGroup = () => rows().filter((r) => r.hasAttribute("data-in")).map((r) => r.querySelector("b")!.textContent);
  const slide = async (slider: Element, v: number) => { slider.dispatchEvent(new CustomEvent("volume", { detail: v, bubbles: true, composed: true })); await settle(); };
  const link = async (name: string) => { row(name).querySelector<HTMLButtonElement>("button.lk")!.click(); await settle(); };
  return { f, el, rows, row, inGroup, slide, link };
}

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-volume", () => {
  it("lists every speaker by name, marks the shown group and counts who is playing", async () => {
    const { el, rows, inGroup } = await mount();
    expect(rows().map((r) => r.querySelector("b")!.textContent)).toEqual(["Kitchen", "Study"]);
    expect(inGroup()).toEqual(["Kitchen"]);
    expect(el.shadowRoot!.querySelector("h3")!.textContent!.replace(/\s+/g, " ").trim()).toBe("Speakers 1 of 2 playing");
    expect(el.shadowRoot!.querySelector(".all")).toBeNull();
  });

  it("a row sets that speaker's volume", async () => {
    const { f, row, slide } = await mount();
    await slide(row("Study").querySelector("re-volume")!, 33);
    expect(calls(f.sent)).toEqual([["POST /api/v1/speakers/r3/volume", { volume: 33 }]]);
  });

  it("the link button joins a speaker to the shown group; the only member can't leave", async () => {
    const { f, row, link, inGroup } = await mount();
    expect(row("Kitchen").querySelector<HTMLButtonElement>("button.lk")!.disabled).toBe(true);
    await link("Study");
    expect(calls(f.sent)).toEqual([["PUT /api/v1/groups", { coordinator_id: "r2", member_ids: ["r3"] }]]);
    expect(inGroup()).toEqual(["Kitchen", "Study"]);
  });

  it("grouped: All sets the group volume", async () => {
    const { f, el, slide } = await mount({ speaker: "Kitchen" }, grouped());
    await slide(el.shadowRoot!.querySelector(".all re-volume")!, 60);
    expect(calls(f.sent)).toEqual([["POST /api/v1/groups/g2/volume", { volume: 60 }]]);
  });

  it("unlinking the card's own speaker stays on the group being edited", async () => {
    const { link, inGroup } = await mount({ speaker: "Kitchen" }, grouped());
    await link("Kitchen");
    expect(inGroup()).toEqual(["Study"]);
  });

  it("a link change keeps a linked card on its speaker when that speaker stays in the group", async () => {
    const s = grouped();
    s.speakers.r4 = { ...s.speakers.r3!, id: "r4", name: "Hall", group_id: "g4" };
    s.groups.g4 = { ...s.groups.g2!, id: "g4", coordinator_id: "r4", member_ids: ["r4"], name: "Hall", playback: "stopped" };
    localStorage.setItem("roomencore.pill.vol", "r3");
    const { link } = await mount({ pill: "vol" }, s);
    await link("Hall");
    expect(localStorage.getItem("roomencore.pill.vol")).toBe("r3");
    localStorage.clear();
  });

  it("the speaker button switches which group is marked", async () => {
    const { el, inGroup } = await mount();
    el.shadowRoot!.querySelector("re-speaker-switcher")!.dispatchEvent(new CustomEvent("select", { detail: "g3" }));
    await settle();
    expect(inGroup()).toEqual(["Study"]);
  });

  it("is listed in the card picker", () => {
    const cards = (window as unknown as { customCards: Array<{ type: string }> }).customCards;
    expect(cards.some((c) => c.type === "roomencore-volume")).toBe(true);
  });
});
