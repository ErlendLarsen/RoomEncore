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
