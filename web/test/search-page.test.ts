import { afterEach, describe, expect, it } from "vitest";
import "../src/views/search-page";
import type { SearchPage } from "../src/views/search-page";
import type { SearchModel } from "../src/search-model";

afterEach(() => { document.body.innerHTML = ""; });

async function mount(model: SearchModel | null = null) {
  const el = document.createElement("re-search-page") as SearchPage;
  el.model = model;
  document.body.append(el);
  await el.updateComplete;
  const inner = el.shadowRoot!.querySelector("re-search") as HTMLElement & { updateComplete: Promise<boolean> };
  await inner.updateComplete;
  return { el, inner };
}

describe("<re-search-page>", () => {
  it("has a back button that fires back", async () => {
    const { el } = await mount();
    let n = 0;
    el.addEventListener("back", () => n++);
    const btn = el.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-label=Back]")!;
    btn.click();
    expect(n).toBe(1);
  });

  it("Escape fires back", async () => {
    const { el } = await mount();
    let n = 0;
    el.addEventListener("back", () => n++);
    el.shadowRoot!.querySelector("re-search")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(n).toBe(1);
  });

  it("passes the model to re-search", async () => {
    const model = { query: "x" } as unknown as SearchModel;
    const { inner } = await mount(model);
    expect((inner as unknown as { model: SearchModel }).model).toBe(model);
  });

  it("focuses the search field", async () => {
    const { inner } = await mount();
    expect(inner.shadowRoot!.activeElement?.localName).toBe("input");
  });
});
