import { afterEach, describe, expect, it } from "vitest";
import "../src/views/install-hint";
import type { InstallHint } from "../src/views/install-hint";

function setStandalone(v: boolean | undefined) {
  Object.defineProperty(navigator, "standalone", { value: v, configurable: true });
}

async function mount() {
  const el = document.createElement("re-install-hint") as InstallHint;
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const shown = (el: InstallHint) => !!el.shadowRoot!.querySelector("[role=note]");

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); setStandalone(undefined); });

describe("<re-install-hint>", () => {
  it("shows in iOS Safari when not installed, hides on dismiss, stays hidden", async () => {
    setStandalone(false);
    const el = await mount();
    expect(shown(el)).toBe(true);
    expect(el.shadowRoot!.textContent).toContain("Add to Home Screen");
    el.shadowRoot!.querySelector<HTMLButtonElement>("button[aria-label=Dismiss]")!.click();
    await el.updateComplete;
    expect(shown(el)).toBe(false);
    el.remove();
    expect(shown(await mount())).toBe(false);
  });

  it("sits above the dock, not over the header", () => {
    const css = (customElements.get("re-install-hint") as unknown as { styles: { cssText: string }[] }).styles
      .map((s) => s.cssText).join(" ").replace(/\s+/g, " ");
    expect(css).toMatch(/:host \{[^}]*bottom: calc\(max\(var\(--dock-h, 0px\), var\(--sa-b\)\) \+ var\(--s2\)\)/);
    expect(css).not.toMatch(/:host \{[^}]*top: 0/);
  });

  it("never shows when installed or outside iOS Safari", async () => {
    setStandalone(true);
    expect(shown(await mount())).toBe(false);
    setStandalone(undefined);
    expect(shown(await mount())).toBe(false);
  });
});
