import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/row-group";
import { rowControls, type RowView } from "../src/views/row-group";

afterEach(() => { document.body.innerHTML = ""; });

async function row(attrs: Record<string, unknown> = {}, child?: HTMLElement) {
  const el = document.createElement("re-row") as RowView;
  Object.assign(el, attrs);
  if (child) el.append(child);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

describe("<re-row-group>", () => {
  it("renders the heading and its rows", async () => {
    const g = document.createElement("re-row-group") as HTMLElement & { heading: string; updateComplete: Promise<boolean> };
    g.heading = "Speakers";
    g.append(document.createElement("re-row"), document.createElement("re-row"));
    document.body.append(g);
    await g.updateComplete;
    expect(g.shadowRoot!.querySelector("h3")!.textContent).toBe("Speakers");
    const panel = g.shadowRoot!.querySelector("[role=group]")!;
    expect(panel.getAttribute("aria-label")).toBe("Speakers");
    expect(g.querySelectorAll("re-row").length).toBe(2);
  });
});

describe("<re-row>", () => {
  it("shows label and value", async () => {
    const el = await row({ label: "Timezone", value: "Europe/Oslo" });
    expect(el.shadowRoot!.textContent).toContain("Timezone");
    expect(el.shadowRoot!.textContent).toContain("Europe/Oslo");
  });

  it("a chevron row is a button that fires click", async () => {
    const el = await row({ label: "Accounts", chevron: true });
    const on = vi.fn();
    el.addEventListener("click", on);
    const buttons = el.shadowRoot!.querySelectorAll("button");
    expect(buttons.length).toBe(1);
    buttons[0]!.click();
    expect(on).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector(".chev svg")).not.toBeNull();
  });

  it("a plain row is not a button", async () => {
    const el = await row({ label: "Name" });
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
  });

  it("slotted control replaces the value", async () => {
    const el = await row({ label: "Name", value: "x" }, document.createElement("input"));
    expect(el.shadowRoot!.querySelector(".value")).toBeNull();
    const slot = el.shadowRoot!.querySelector("slot")!;
    expect(slot.assignedElements().length).toBe(1);
  });

  it("disabled chevron row does not fire", async () => {
    const el = await row({ label: "Accounts", chevron: true, disabled: true });
    expect(el.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  });
});

describe("rowControls", () => {
  it("exports rowControls", () => {
    expect(rowControls.cssText).toContain(".act");
    expect(rowControls.cssText).toContain(".seg");
    expect(rowControls.cssText).toContain("select");
  });
});
