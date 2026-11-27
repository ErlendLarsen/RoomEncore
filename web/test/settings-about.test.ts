import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/settings-about";
import type { SettingsAbout } from "../src/views/settings-about";

afterEach(() => { document.body.innerHTML = ""; });
const tick = () => new Promise((r) => setTimeout(r, 0));

async function mount(health: () => Promise<{ status: string; version: string }>) {
  const el = document.createElement("re-settings-about") as SettingsAbout;
  el.api = { health } as never;
  document.body.append(el);
  await el.updateComplete; await tick(); await el.updateComplete;
  return el;
}

describe("<re-settings-about>", () => {
  it("shows the server version", async () => {
    const el = await mount(async () => ({ status: "ok", version: "0.12.0" }));
    expect((el.shadowRoot!.querySelector("[data-version]") as HTMLElement & { value: string }).value).toBe("0.12.0");
  });
  it("hides Version when the call fails", async () => {
    const el = await mount(async () => { throw new Error("down"); });
    expect(el.shadowRoot!.querySelector("[data-version]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("re-row").length).toBe(1);
  });
  it("asks once", async () => {
    const health = vi.fn(async () => ({ status: "ok", version: "0.12.0" }));
    const el = await mount(health);
    el.requestUpdate(); await el.updateComplete;
    el.requestUpdate(); await el.updateComplete;
    expect(health).toHaveBeenCalledTimes(1);
  });
});
