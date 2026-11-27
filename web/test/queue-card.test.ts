import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/card/queue-card";
import type { RoomEncoreCardBase } from "../src/card/base-card";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";
import { multiHousehold } from "./fixtures";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const queueBody = { items: [0, 1, 2].map((i) => ({ position: i, track: { title: `t${i}`, artist: "A", album: null, art_url: null, duration_s: 200, uri: `u${i}`, service: null } })), total: 3, queue_version: 1 };
const paths = (sent: Array<Record<string, unknown>>) => sent.map((m) => `${m.method} ${m.path}`);

async function mount(cfg: Record<string, unknown>) {
  const f = fakeHass({ routes: {
    "GET /api/v1/state": { status: 200, body: multiHousehold() },
    "GET /api/v1/groups/g2/queue?offset=0&limit=100": { status: 200, body: queueBody },
    "GET /api/v1/groups/g9/queue?offset=0&limit=100": { status: 200, body: queueBody },
    "POST /api/v1/groups/g2/queue/2/play": { status: 204 },
  } });
  const el = document.createElement("roomencore-queue") as RoomEncoreCardBase & { getCardSize(): number };
  el.setConfig(cfg);
  document.body.append(el);
  el.hass = f.hass;
  await settle();
  return { f, el };
}

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("roomencore-queue", () => {
  it("shows the resolved group's queue at the configured height", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    expect(paths(f.sent).some((p) => p.startsWith("GET /api/v1/groups/g2/queue"))).toBe(true);
    const q = el.shadowRoot!.querySelector("re-queue") as HTMLElement;
    expect(q.style.height).toBe("420px");
    expect(q.hasAttribute("inline")).toBe(true);
    expect(el.getCardSize()).toBe(6);
    el.setConfig({ speaker: "Kitchen", height: 300 });
    await settle();
    expect((el.shadowRoot!.querySelector("re-queue") as HTMLElement).style.height).toBe("300px");
  });

  it("follows a regroup", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    f.sent.length = 0;
    const next = multiHousehold();
    next.groups = { g9: { ...next.groups.g2!, id: "g9" }, g3: next.groups.g3! };
    next.speakers.r2!.group_id = "g9";
    f.push({ type: "state", state: next });
    await settle();
    expect(paths(f.sent).some((p) => p.startsWith("GET /api/v1/groups/g9/queue"))).toBe(true);
    void el;
  });

  it("actions use the resolved group", async () => {
    const { f, el } = await mount({ speaker: "Kitchen" });
    const q = el.shadowRoot!.querySelector("re-queue") as HTMLElement;
    const btn = [...q.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.main")].find((b) => b.getAttribute("aria-label") === "Play t2")!;
    btn.click();
    await settle();
    expect(paths(f.sent)).toContain("POST /api/v1/groups/g2/queue/2/play");
  });

  it("toasts for events it can't handle", async () => {
    const { el } = await mount({ speaker: "Kitchen" });
    const q = el.shadowRoot!.querySelector("re-queue")!;
    q.dispatchEvent(new CustomEvent("playlist-add", { bubbles: true, composed: true }));
    await settle();
    expect(el.shadowRoot!.querySelector("re-toast")!.shadowRoot!.textContent).toContain("Open RoomEncore to do that");
  });
});
