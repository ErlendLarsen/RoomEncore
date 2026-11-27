import { afterEach, describe, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { kindChips, sourceTabs, type NavItem } from "../src/views/library-nav";

const items: NavItem[] = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }];
let host: HTMLDivElement;
function mount(t: unknown) {
  host = document.createElement("div");
  document.body.appendChild(host);
  render(t as never, host);
  return host;
}
afterEach(() => host?.remove());
const tabs = () => [...host.querySelectorAll<HTMLButtonElement>("[role=tab]")];
const key = (k: string) => host.querySelector("[role=tablist]")!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

describe("sourceTabs", () => {
  it("tabs render", () => {
    mount(sourceTabs(items, "a", () => {}));
    expect(tabs().map((t) => t.textContent?.trim())).toEqual(["A", "B", "C"]);
    expect(tabs().map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(tabs().map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    const list = host.querySelector("[role=tablist]")!;
    expect(list.getAttribute("aria-label")).toBe("Source");
  });
  it("click picks", () => {
    const pick = vi.fn();
    mount(sourceTabs(items, "a", pick));
    tabs()[1]!.click();
    expect(pick).toHaveBeenCalledOnce();
    expect(pick).toHaveBeenCalledWith("b");
  });
  it("arrow keys", () => {
    const pick = vi.fn();
    mount(sourceTabs(items, "b", pick));
    key("ArrowRight");
    expect(pick).toHaveBeenLastCalledWith("c");
    expect(document.activeElement).toBe(tabs()[2]);
    key("Home"); expect(pick).toHaveBeenLastCalledWith("a");
    key("End"); expect(pick).toHaveBeenLastCalledWith("c");
    key("x"); key("Enter");
    expect(pick).toHaveBeenCalledTimes(3);
    mount(sourceTabs(items, "c", pick)); key("ArrowRight");
    expect(pick).toHaveBeenLastCalledWith("a");
    mount(sourceTabs(items, "a", pick)); key("ArrowLeft");
    expect(pick).toHaveBeenLastCalledWith("c");
  });
  it("trailing sits outside the tablist", () => {
    mount(sourceTabs(items, "a", () => {}, html`<button class="services">x</button>`));
    expect(host.querySelector(".bar > .services")).not.toBeNull();
    expect(host.querySelector("[role=tablist] .services")).toBeNull();
    mount(sourceTabs([], "a", () => {}, html`<button class="services">x</button>`));
    expect(host.querySelector("[role=tablist]")).toBeNull();
    expect(host.querySelector(".services")).not.toBeNull();
  });
});

describe("kindChips", () => {
  it("chips render", () => {
    mount(kindChips(items, "b", () => {}));
    const chips = [...host.querySelectorAll("button.chip")];
    expect(chips.map((c) => c.querySelector(".pill")?.textContent)).toEqual(["A", "B", "C"]);
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(host.querySelector(".chips")!.getAttribute("aria-label")).toBe("Library");
  });
  it("chip click", () => {
    const pick = vi.fn();
    mount(kindChips(items, "a", pick));
    const chips = host.querySelectorAll<HTMLButtonElement>("button.chip");
    chips[2]!.click(); chips[0]!.click();
    expect(pick).toHaveBeenNthCalledWith(1, "c");
    expect(pick).toHaveBeenNthCalledWith(2, "a");
  });
  it("no chips for no kinds", () => {
    mount(kindChips([], "", () => {}));
    expect(host.querySelector(".chips")).toBeNull();
  });
});
