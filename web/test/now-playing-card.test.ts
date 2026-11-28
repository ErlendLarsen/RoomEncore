import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/now-playing-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const queueBody = { items: [], total: 0, queue_version: 1 };
const paths = (sent: Array<Record<string, unknown>>) => sent.map((m) => `${m.method} ${m.path}`);

async function mount(cfg: Record<string, unknown>, state = multiHousehold()) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: state },
    "GET /api/v1/groups/g2/queue?offset=0&limit=100": { status: 200, body: queueBody },
    "POST /api/v1/groups/g2/pause": { status: 204 },
    "POST /api/v1/groups/g2/play": { status: 204 },
  } });
  const el = document.createElement("roomencore-now-playing") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}
const q = (el: HTMLElement, sel: string) => el.shadowRoot!.querySelector(sel) as (HTMLElement & Record<string, any>) | null;
const fire = (t: Element, type: string) => t.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true }));

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-now-playing", () => {
  it("shows mini player for resolved group", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    expect(q(el, "re-mini-player")!.group.id).toBe("g2");
  });

  it("idle shows nothing playing", async () => {
    const s = multiHousehold();
    s.groups.g2 = { ...s.groups.g2!, track: null };
    const { el } = await mount({ speaker: "Kitchen" }, s);
    expect(el.shadowRoot!.textContent).toContain("Nothing playing in Kitchen");
    expect(q(el, "re-mini-player")).toBeNull();
  });

  it("names the picked speaker when it is idle, not the configured one", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    q(el, "re-speaker-switcher")!.dispatchEvent(new CustomEvent("select", { detail: "g3" }));
    await settle();
    expect(el.shadowRoot!.textContent).toContain("Nothing playing in Study");
  });

  it("expand opens now playing with speakers", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    fire(q(el, "re-mini-player")!, "expand");
    await settle();
    const np = q(el, "re-now-playing")!;
    expect(np.open).toBe(true);
    expect(np.speakers.map((r: { id: string }) => r.id)).toEqual(["r2"]);
    fire(np, "close");
    await settle();
    expect(q(el, "re-now-playing")!.open).toBe(false);
  });

  it("queue opens queue sheet", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    fire(q(el, "re-mini-player")!, "expand");
    await settle();
    fire(q(el, "re-now-playing")!, "queue");
    await settle();
    expect(q(el, "re-queue")!.open).toBe(true);
    expect(q(el, "re-now-playing")!.open).toBe(false);
    expect(paths(f.sent).some((p) => p.startsWith("GET /api/v1/groups/g2/queue"))).toBe(true);
    fire(q(el, "re-queue")!, "close");
    await settle();
    expect(q(el, "re-queue")!.open).toBe(false);
  });

  it("play button posts for resolved group", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    const mp = q(el, "re-mini-player")!;
    const btn = [...mp.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")].find((b) => /^(Play|Pause)$/.test(b.getAttribute("aria-label") ?? ""))!;
    btn.click();
    await settle();
    expect(paths(f.sent).some((p) => p.startsWith("POST /api/v1/groups/g2/"))).toBe(true);
  });

  it("toasts for unhandled events", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    fire(q(el, "re-mini-player")!, "group");
    await settle();
    expect(el.shadowRoot!.querySelector("re-toast")!.shadowRoot!.textContent).toContain("Open RoomEncore to do that");
  });

  it("getCardSize is 2", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    expect(el.getCardSize()).toBe(2);
  });
});
