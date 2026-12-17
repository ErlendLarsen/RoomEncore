import { afterEach, describe, expect, it } from "vitest";
import "../src/views/queue-view";
import type { QueueView } from "../src/views/queue-view";

afterEach(() => { document.body.innerHTML = ""; });

describe("re-queue inline", () => {
  it("has no close or scrim, is not modal, and is not inert while open is false", async () => {
    const el = document.createElement("re-queue") as QueueView;
    el.inline = true;
    document.body.append(el);
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector(".scrim")).toBeNull();
    expect(root.querySelector('[aria-label="Close queue"]')).toBeNull();
    expect(root.querySelector(".panel")!.getAttribute("aria-modal")).toBeNull();
    expect((root.querySelector(".sheet") as HTMLElement).inert).toBe(false);
    expect(el.hasAttribute("inline")).toBe(true);
  });

  it("keeps the modal sheet by default", async () => {
    const el = document.createElement("re-queue") as QueueView;
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".scrim")).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[aria-label="Close queue"]')).not.toBeNull();
  });
});

describe("re-queue clear", () => {
  async function make(total: number, inline: boolean) {
    const calls: string[] = [];
    const el = document.createElement("re-queue") as QueueView;
    el.inline = inline;
    el.group = { id: "g1" } as never;
    el.model = { total, item: () => null, ensure() {}, reload: async () => { calls.push("reload"); } } as never;
    el.actions = { clearQueue: async (g: string) => { calls.push(`clear:${g}`); } } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, calls, btn: () => el.shadowRoot!.querySelector<HTMLButtonElement>("[data-clear]") };
  }

  it("shows the button only when the queue has items, inline and in the sheet", async () => {
    for (const inline of [true, false]) {
      expect((await make(3, inline)).btn()?.textContent).toContain("Clear queue");
      expect((await make(0, inline)).btn()).toBeNull();
    }
  });

  it("styles clear as a glass button", async () => {
    expect((await make(3, true)).btn()!.classList.contains("glass")).toBe(true);
  });

  it("drops an open row menu when the group changes", async () => {
    const { el } = await make(3, true);
    (el as unknown as { menu: number | null }).menu = 1;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".menu")).not.toBeNull();
    el.group = { id: "g2" } as never;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".menu")).toBeNull();
  });

  it("clears then reloads after confirm", async () => {
    const { calls, btn } = await make(3, true);
    const orig = window.confirm; window.confirm = () => true;
    btn()!.click();
    await new Promise((r) => setTimeout(r, 0));
    window.confirm = orig;
    expect(calls).toEqual(["clear:g1", "reload"]);
  });

  it("does nothing when confirm is declined", async () => {
    const { calls, btn } = await make(3, false);
    const orig = window.confirm; window.confirm = () => false;
    btn()!.click();
    await new Promise((r) => setTimeout(r, 0));
    window.confirm = orig;
    expect(calls).toEqual([]);
  });
});

describe("re-queue View album and View artist", () => {
  async function menuFor(links: string[], uri: string) {
    const el = document.createElement("re-queue") as QueueView;
    el.inline = true;
    el.open = true;
    el.links = links;
    el.group = { id: "g1" } as never;
    el.model = { total: 1, item: () => ({ track: { title: "Dreams", uri } }), ensure() {} } as never;
    document.body.append(el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>(".more")!.click();
    await el.updateComplete;
    const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".menu button")];
    return { el, rows, row: (label: string) => rows().find((b) => b.textContent!.trim() === label) };
  }
  const spotify = "x-sonos-spotify:spotify%3Atrack%3Aabc?sid=9&flags=8232&sn=1";

  it("shows both with links on a Spotify row, and fires view-links", async () => {
    const { el, row } = await menuFor(["spotify"], spotify);
    expect(row("View artist")).toBeDefined();
    let detail: unknown;
    el.addEventListener("view-links", (e) => { detail = (e as CustomEvent).detail; });
    row("View album")!.click();
    await el.updateComplete;
    expect(detail).toEqual({ ref: "spotify:track:spotify:track:abc", to: "album" });
    expect(el.shadowRoot!.querySelector(".menu")).toBeNull();
  });

  it("Start Radio fires with the row's song", async () => {
    const { el, row } = await menuFor(["spotify"], spotify);
    let detail: unknown;
    el.addEventListener("view-links", (e) => { detail = (e as CustomEvent).detail; });
    row("Start Radio")!.click();
    await el.updateComplete;
    expect(detail).toEqual({ ref: "spotify:track:spotify:track:abc", to: "radio" });
    expect(el.shadowRoot!.querySelector(".menu")).toBeNull();
  });

  it("offers them on an Apple row when apple has links", async () => {
    const { el, row } = await menuFor(["apple"], "x-sonosapi-hls-static:song%3A123?sid=204&sn=2");
    let detail: unknown;
    el.addEventListener("view-links", (e) => { detail = (e as CustomEvent).detail; });
    row("View album")!.click();
    expect(detail).toEqual({ ref: "apple:track:123", to: "album" });
  });

  it("shows neither without links, or on another service's row", async () => {
    const apple = "x-sonos-http:song%3a123.mp4?sid=204&sn=2";
    for (const [links, uri] of [[[], spotify], [["apple"], spotify], [["spotify"], apple], [["spotify", "apple"], "x-sonos-http:song.mp4?sid=204"]] as const) {
      const { row } = await menuFor([...links], uri);
      expect(row("Remove")).toBeDefined();
      expect(row("View album")).toBeUndefined();
      expect(row("View artist")).toBeUndefined();
      expect(row("Start Radio")).toBeUndefined();
    }
  });
});

describe("re-queue clear played", () => {
  async function make(queue_position: number | null, resume_position: number | null = null, playing = true) {
    const calls: string[] = [];
    const el = document.createElement("re-queue") as QueueView;
    el.inline = true;
    el.group = { id: "g1", queue_position, resume_position, track: playing ? { kind: queue_position === null ? "radio" : null } : null } as never;
    el.model = { total: 6, item: () => null, ensure() {}, reload: async () => { calls.push("reload"); } } as never;
    el.actions = { clearPlayed: async (g: string) => { calls.push(`played:${g}`); } } as never;
    document.body.append(el);
    await el.updateComplete;
    return { el, calls, btn: () => el.shadowRoot!.querySelector<HTMLButtonElement>("[data-played]") };
  }

  it("is offered only when songs before the current one have played", async () => {
    expect((await make(3)).btn()?.textContent).toContain("Clear played");
    expect((await make(0)).btn()).toBeNull();
    expect((await make(null, 3)).btn()).toBeNull();
  });

  it("removes them without asking, then reloads", async () => {
    const { calls, btn } = await make(3);
    btn()!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(["played:g1", "reload"]);
  });

  it("has no Move to top in a row's menu", async () => {
    const { el } = await make(3);
    (el as unknown as { menu: number | null }).menu = 4;
    await el.updateComplete;
    const items = [...el.shadowRoot!.querySelectorAll("[role=menuitem]")].map((b) => b.textContent!.trim());
    expect(items).toContain("Play next");
    expect(items.join()).not.toContain("Move to top");
  });
});

describe("re-queue reorder", () => {
  async function make(total = 6) {
    const calls: string[] = [];
    const el = document.createElement("re-queue") as QueueView;
    el.inline = true;
    el.group = { id: "g1", queue_position: 1 } as never;
    el.model = { total, item: (p: number) => ({ position: p, track: { title: `t${p}` } }), ensure() {},
      move: (a: number, b: number) => calls.push(`model:${a}>${b}`), reload: async () => { calls.push("reload"); } } as never;
    el.actions = { moveInQueue: async (g: string, a: number, b: number) => { calls.push(`move:${g}:${a}>${b}`); } } as never;
    document.body.append(el);
    await el.updateComplete;
    const grip = (p: number) => el.shadowRoot!.querySelectorAll<HTMLElement>(".grip")[p]!;
    const ptr = (type: string, y: number) => Object.assign(new MouseEvent(type, { clientY: y, button: 0, bubbles: true, cancelable: true }), { pointerId: 1 });
    return { el, calls, grip, ptr };
  }
  const slot = (el: QueueView, p: number) => el.shadowRoot!.querySelectorAll<HTMLElement>(".slot")[p]!;

  it("drags a row down two places: the others make room, and it moves on drop", async () => {
    const { el, calls, grip, ptr } = await make();
    grip(0).dispatchEvent(ptr("pointerdown", 100));
    grip(0).dispatchEvent(ptr("pointermove", 100 + 125));  // a little over two rows (60px each)
    await el.updateComplete;
    expect(slot(el, 0).hasAttribute("data-lift")).toBe(true);
    expect(slot(el, 0).style.transform).toBe("translateY(125px)");
    expect(slot(el, 1).style.transform).toBe("translateY(-60px)");
    expect(slot(el, 2).style.transform).toBe("translateY(-60px)");
    expect(slot(el, 3).style.transform).toBe("");
    grip(0).dispatchEvent(ptr("pointerup", 225));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(["model:0>2", "move:g1:0>2", "reload"]);
    expect(slot(el, 0).hasAttribute("data-lift")).toBe(false);
  });

  it("drags a row up and stops at the first and last place", async () => {
    const { el, calls, grip, ptr } = await make();
    grip(3).dispatchEvent(ptr("pointerdown", 500));
    grip(3).dispatchEvent(ptr("pointermove", 500 - 900));
    grip(3).dispatchEvent(ptr("pointerup", 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls[0]).toBe("model:3>0");
    calls.length = 0;
    grip(3).dispatchEvent(ptr("pointerdown", 100));
    grip(3).dispatchEvent(ptr("pointermove", 100 + 900));
    grip(3).dispatchEvent(ptr("pointerup", 1000));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls[0]).toBe("model:3>5");
    void el;
  });

  it("changes nothing when dropped where it was or cancelled", async () => {
    const { calls, grip, ptr } = await make();
    grip(2).dispatchEvent(ptr("pointerdown", 100));
    grip(2).dispatchEvent(ptr("pointermove", 110));
    grip(2).dispatchEvent(ptr("pointerup", 110));
    grip(2).dispatchEvent(ptr("pointerdown", 100));
    grip(2).dispatchEvent(ptr("pointermove", 300));
    grip(2).dispatchEvent(ptr("pointercancel", 300));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([]);
  });

  it("moves one place with the arrow keys on the handle", async () => {
    const { calls, grip } = await make();
    grip(2).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    grip(2).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    grip(0).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));  // already first
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.filter((c) => c.startsWith("move:"))).toEqual(["move:g1:2>1", "move:g1:2>3"]);
  });
});
