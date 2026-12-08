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
