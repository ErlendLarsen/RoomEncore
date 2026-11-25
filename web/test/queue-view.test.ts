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
