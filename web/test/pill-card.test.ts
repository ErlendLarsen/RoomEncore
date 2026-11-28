import { html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/pill-card";
import "../src/card/party-card";
import { RoomEncoreCardBase, registerCard } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { watchPill } from "../src/card/pill-store";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

class LinkedCard extends RoomEncoreCardBase {
  protected renderBody() { return html`<p class="g">${this.group?.name}</p>`; }
  go(id: string) { this.follow(id); }
}
registerCard("test-linked-card", LinkedCard, "Test", "t");

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
let n = 0;
const fresh = () => `pill-${++n}`; // pills live for the page, so each test gets its own name

async function mount(tag: string, cfg: Record<string, unknown>) {
  const f = fakeHass({ routes: { "GET /api/v1/state": { status: 200, body: multiHousehold() }, "GET /api/v1/party": { status: 200, body: null } } });
  const el = document.createElement(tag) as LinkedCard;
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return el;
}
const button = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLElement>(".pick-speaker");
const shows = (el: HTMLElement) => el.shadowRoot!.querySelector(".g")?.textContent;
const choose = async (el: HTMLElement, group: string) => {
  el.shadowRoot!.querySelector("re-speaker-switcher")!.dispatchEvent(new CustomEvent("select", { detail: group }));
  await settle();
};

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-pill", () => {
  it("needs a name, and pill must be a name", () => {
    const pill = document.createElement("roomencore-pill") as RoomEncoreCardBase;
    expect(() => pill.setConfig({})).toThrow("name is required");
    const card = document.createElement("test-linked-card") as LinkedCard;
    expect(() => card.setConfig({ pill: "" })).toThrow("pill must be a non-empty string");
  });

  it("is only the speaker button, even with show_selector false", async () => {
    const el = await mount("roomencore-pill", { name: fresh(), speaker: "Study", show_selector: false });
    expect(button(el)!.textContent).toContain("A study");
    expect(el.shadowRoot!.querySelector(".note")).toBeNull();
  });

  it("linked cards hide their button and start where the pill starts, in either mount order", async () => {
    const name = fresh();
    const early = await mount("test-linked-card", { pill: name, speaker: "Kitchen" });
    expect(shows(early)).toBe("B kitchen"); // no pill yet: its own setting
    await mount("roomencore-pill", { name, speaker: "Study" });
    const late = await mount("test-linked-card", { pill: name });
    expect([shows(early), shows(late)]).toEqual(["A study", "A study"]);
    expect(button(early)).toBeNull();
  });

  it("picking on the pill moves its linked cards, not others", async () => {
    const name = fresh();
    const pill = await mount("roomencore-pill", { name, speaker: "Kitchen" });
    const linked = await mount("test-linked-card", { pill: name });
    const other = await mount("test-linked-card", { speaker: "Kitchen" });
    await choose(pill, "g3");
    expect(shows(linked)).toBe("A study");
    expect(shows(other)).toBe("B kitchen");
    expect(button(pill)!.textContent).toContain("A study");
  });

  it("remembers the choice in this browser", async () => {
    const name = fresh();
    await choose(await mount("roomencore-pill", { name, speaker: "Kitchen" }), "g3");
    expect(localStorage.getItem(`roomencore.pill.${name}`)).toBe("r3");
    const saved = fresh();
    localStorage.setItem(`roomencore.pill.${saved}`, "r3");
    expect(button(await mount("roomencore-pill", { name: saved, speaker: "Kitchen" }))!.textContent).toContain("A study");
  });

  it("a remembered speaker that is gone falls back to the pill's start", async () => {
    const name = fresh();
    localStorage.setItem(`roomencore.pill.${name}`, "gone");
    await mount("roomencore-pill", { name, speaker: "Study" });
    expect(shows(await mount("test-linked-card", { pill: name, speaker: "Kitchen" }))).toBe("A study");
  });

  it("a linked card that follows a speaker moves the pill too", async () => {
    const name = fresh();
    const pill = await mount("roomencore-pill", { name, speaker: "Kitchen" });
    const linked = await mount("test-linked-card", { pill: name });
    linked.go("r3");
    await settle();
    expect(button(pill)!.textContent).toContain("A study");
  });

  it("two pill cards sharing a name with different starts settle on one, without looping", async () => {
    const name = fresh();
    const linked = await mount("test-linked-card", { pill: name });
    let told = 0;
    const stop = watchPill(name, () => { told++; });
    await mount("roomencore-pill", { name, speaker: "Kitchen" });
    await mount("roomencore-pill", { name, speaker: "Study" });
    stop();
    expect(told).toBeLessThan(5);
    expect(shows(linked)).toBe("A study");
  });

  it("the party card can be linked", async () => {
    const name = fresh();
    await mount("roomencore-pill", { name, speaker: "Study" });
    const party = await mount("roomencore-party", { pill: name });
    expect(button(party)).toBeNull();
    expect((party as unknown as { group: { id: string } }).group.id).toBe("g3");
  });

  it("is listed in the card picker with a usable starting config", () => {
    const cards = (window as unknown as { customCards: Array<{ type: string }> }).customCards;
    expect(cards.some((c) => c.type === "roomencore-pill")).toBe(true);
    const ctor = customElements.get("roomencore-pill") as unknown as { getStubConfig(h: unknown): { name: string } };
    expect(ctor.getStubConfig({}).name).toBe("main");
  });
});
