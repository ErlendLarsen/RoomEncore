import { html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoomEncoreCardBase, registerCard } from "../src/card/base-card";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";
import { setArtBuilder, webArtSrc } from "../src/art";

class TestCard extends RoomEncoreCardBase {
  protected renderBody() { return html`<p class="g">${this.group?.name}</p>`; }
}
registerCard("test-re-card", TestCard, "Test", "t");

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const text = (c: HTMLElement) => c.shadowRoot!.textContent ?? "";
const states = { "media_player.kitchen": { attributes: { friendly_name: "kitchen" } } };

async function mount(cfg: Record<string, unknown>, opts: Parameters<typeof fakeHass>[0] = {}) {
  const f = fakeHass({ routes: { "GET /api/v1/state": { status: 200, body: multiHousehold() } }, ...opts });
  const el = document.createElement("test-re-card") as TestCard;
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("RoomEncoreCardBase", () => {
  it("rejects a non media_player entity", () => {
    const el = document.createElement("test-re-card") as TestCard;
    expect(() => el.setConfig({ entity: "light.x" })).toThrow("entity must be a media_player entity");
  });

  it("entity resolves through registry and caches", async () => {
    const { f, el } = await mount({ entity: "media_player.kitchen" }, { registry: { "media_player.kitchen": { unique_id: "r2", platform: "roomencore" } }, states });
    expect(text(el)).toContain("B kitchen");
    el.hass = { ...f.hass };
    await settle();
    expect(f.sent.filter((m) => m.type === "config/entity_registry/get")).toHaveLength(1);
  });

  it("entity falls back to friendly name", async () => {
    const { el } = await mount({ entity: "media_player.kitchen" }, { registry: "fail", states });
    expect(text(el)).toContain("B kitchen");
  });

  it("speaker name config", async () => {
    const { el } = await mount({ speaker: "KITCHEN" });
    expect(text(el)).toContain("B kitchen");
  });

  it("missing speaker shows notice", async () => {
    const { el } = await mount({ speaker: "Attic" });
    expect(text(el)).toContain("Speaker not found: Attic");
  });

  it("no speaker picks playing first then name, ignoring selection", async () => {
    const { f, el } = await mount({});
    expect(text(el)).toContain("B kitchen");
    const { acquireSession } = await import("../src/card/card-session");
    const s = acquireSession(f.hass);
    s.store.select("g3");
    s.release();
    await settle();
    expect(text(el)).toContain("B kitchen");
  });

  it("a stale registry answer is dropped after the entity changes", async () => {
    const f = fakeHass({ routes: { "GET /api/v1/state": { status: 200, body: multiHousehold() } }, states: { ...states, "media_player.study": { attributes: { friendly_name: "study" } } },
      registry: { "media_player.kitchen": { unique_id: "r2", platform: "roomencore" }, "media_player.study": { unique_id: "r3", platform: "roomencore" } } });
    const el = document.createElement("test-re-card") as TestCard;
    el.setConfig({ entity: "media_player.kitchen" });
    document.body.append(el);
    el.hass = f.hass;
    el.setConfig({ entity: "media_player.study" });
    await settle();
    expect(text(el)).toContain("A study");
  });

  it("light and dark blocks both set the surface tokens", async () => {
    const { el } = await mount({});
    const css = el.shadowRoot!.querySelector("style")!.textContent!;
    const block = (sel: string) => css.slice(css.indexOf(sel)).split("}")[0]!;
    for (const sel of [":host([dark]) {", ":host(:not([dark])) {"]) {
      for (const t of ["--bg:", "--shadow-art:", "--shadow-glass:"]) expect(block(sel)).toContain(t);
    }
  });

  it("dark follows hass theme", async () => {
    const { f, el } = await mount({});
    el.hass = { ...f.hass, themes: { darkMode: true } };
    expect(el.hasAttribute("dark")).toBe(true);
    el.hass = { ...f.hass, themes: { darkMode: false } };
    expect(el.hasAttribute("dark")).toBe(false);
  });

  it("reconnect re-acquires and releases cleanly", async () => {
    const { f, el } = await mount({});
    el.remove();
    await settle();
    expect(f.unsub).toHaveBeenCalledTimes(1);
    document.body.append(el);
    await settle();
    expect(f.subs).toHaveLength(2);
    el.remove();
    await settle();
    expect(f.unsub).toHaveBeenCalledTimes(2);
  });

  it("a new hass connection restarts the session", async () => {
    const { f, el } = await mount({});
    const g = fakeHass({ routes: { "GET /api/v1/state": { status: 200, body: multiHousehold() } } });
    el.hass = g.hass;
    await settle();
    expect(f.unsub).toHaveBeenCalledTimes(1);
    expect(g.subs).toHaveLength(1);
    expect(text(el)).toContain("B kitchen");
  });

  it("unhandled events toast", async () => {
    const { el } = await mount({});
    el.shadowRoot!.querySelector(".g")!.dispatchEvent(new CustomEvent("playlist-add", { bubbles: true, composed: true }));
    await settle();
    expect((el.shadowRoot!.querySelector("re-toast") as unknown as { message: string }).message).toBe("Open RoomEncore to do that");
  });

  const pill = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLButtonElement>(".pick-speaker")!;
  const sheet = (el: HTMLElement) => el.shadowRoot!.querySelector("re-speaker-switcher") as HTMLElement & { open: boolean; noGroup: boolean; groups: Array<{ id: string; name: string }>; updateComplete: Promise<boolean> };
  const pick = async (el: HTMLElement, id: string) => {
    sheet(el).dispatchEvent(new CustomEvent("select", { detail: id }));
    await settle();
  };

  it("shows a pill with the group's name that opens the speakers sheet without grouping", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    expect(pill(el).textContent).toContain("B kitchen");
    expect(sheet(el).open).toBe(false);
    pill(el).click();
    expect(sheet(el).open).toBe(true);
    expect(sheet(el).groups.map((g) => g.name)).toEqual(["A study", "B kitchen"]);
    await sheet(el).updateComplete;
    expect(sheet(el).shadowRoot!.querySelector(".grp")).toBeNull();
  });

  it("show_selector: false hides the pill and the sheet", async () => {
    const { el } = await mount({ speaker: "Kitchen", show_selector: false });
    expect(pill(el)).toBeNull();
    expect(sheet(el)).toBeNull();
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("B kitchen");
  });

  it("picking a group switches the card and closes the sheet; setConfig forgets the pick", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    pill(el).click();
    await pick(el, "g3");
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("A study");
    expect(sheet(el).open).toBe(false);
    el.setConfig({ speaker: "Kitchen" });
    await settle();
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("B kitchen");
  });

  it("follows the picked speaker into a new group, and falls back when it is gone", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    await pick(el, "g3");
    const s = multiHousehold();
    s.groups.g9 = { ...s.groups.g3!, id: "g9", name: "Joined" };
    delete s.groups.g3;
    s.speakers.r3!.group_id = "g9";
    f.push({ type: "state", state: s });
    await settle();
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("Joined");
    const gone = multiHousehold();
    delete gone.speakers.r3;
    delete gone.groups.g3;
    f.push({ type: "state", state: gone });
    await settle();
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("B kitchen");
  });

  it("still offers the pill when the configured speaker is missing", async () => {
    const { el } = await mount({ speaker: "Attic" });
    expect(pill(el).textContent).toContain("Choose speaker");
    await pick(el, "g3");
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("A study");
  });

  it("a select event from the card body does not switch speaker", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    el.shadowRoot!.querySelector(".g")!.dispatchEvent(new Event("select", { bubbles: true }));
    await settle();
    expect(el.shadowRoot!.querySelector(".g")!.textContent).toBe("B kitchen");
  });

  it("registerCard twice adds one customCards entry", () => {
    registerCard("test-re-card", TestCard, "Test", "t");
    const w = window as unknown as { customCards: Array<{ type: string }> };
    expect(w.customCards.filter((c) => c.type === "test-re-card")).toHaveLength(1);
  });

  it("getStubConfig picks first roomencore player", () => {
    const e = { "media_player.a": { entity_id: "media_player.a", platform: "sonos" }, "media_player.b": { entity_id: "media_player.b", platform: "roomencore" } };
    expect(RoomEncoreCardBase.getStubConfig({ entities: e } as never)).toEqual({ entity: "media_player.b" });
    expect(RoomEncoreCardBase.getStubConfig({ entities: {} } as never)).toEqual({});
  });
});
