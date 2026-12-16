import { afterEach, describe, expect, it } from "vitest";
import "../src/views/system-view";
import type { SystemView } from "../src/views/system-view";
import { household } from "./fixtures";

async function mount(props: Partial<SystemView> = { state: household() }) {
  const el = document.createElement("re-system") as SystemView;
  Object.assign(el, props);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const rows = (el: SystemView) => [...el.shadowRoot!.querySelectorAll("re-row")] as Array<HTMLElement & { value: string }>;
const row = (el: SystemView, sheet: string) => el.shadowRoot!.querySelector<HTMLElement & { value: string }>(`[data-sheet=${sheet}]`);

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-system>", () => {
  it("groups appear in order", async () => {
    const el = await mount();
    const heads = [...el.shadowRoot!.querySelectorAll("re-row-group")].map((g) => (g as unknown as { heading: string }).heading);
    expect(heads).toEqual(["Speakers", "Music", "Automation", "Phones", "App"]);
  });

  it("speakers row shows the count and opens the group sheet", async () => {
    const el = await mount();
    const r = row(el, "group")!;
    expect(r.value).toBe("2 speakers");
    const seen: string[] = [];
    el.addEventListener("open-sheet", (e) => seen.push((e as CustomEvent<string>).detail));
    (r.shadowRoot!.querySelector("button") as HTMLElement).click();
    expect(seen).toEqual(["group"]);
  });

  it("each row opens its sheet", async () => {
    const el = await mount();
    const seen: string[] = [];
    el.addEventListener("open-sheet", (e) => seen.push((e as CustomEvent<string>).detail));
    for (const s of ["accounts", "automations", "party", "pair-phone", "settings"]) {
      (row(el, s)!.shadowRoot!.querySelector("button") as HTMLElement).click();
    }
    expect(seen).toEqual(["accounts", "automations", "party", "pair-phone", "settings"]);
  });

  it("loading state", async () => {
    const el = await mount({ state: null });
    expect(row(el, "group")!.value).toBe("Loading speakers…");
    expect(rows(el).length).toBe(6);
  });

  it("no speakers", async () => {
    const el = await mount({ state: { version: 1, speakers: {}, groups: {} } });
    expect(row(el, "group")!.value).toBe("No speakers found yet.");
  });

  const status = { state: "off" as const, problem: null, names: [], expires: null, address: null, public_url_covered: null, port_mismatch: false, dns: null };
  const settle = async (el: SystemView) => { await new Promise((r) => setTimeout(r)); await el.updateComplete; };

  it("no HTTPS row without an api", async () => {
    const el = await mount();
    expect(row(el, "https")).toBeNull();
  });

  it("HTTPS row shows the summary and opens its sheet", async () => {
    const el = await mount({ state: household(), httpsApi: { httpsStatus: async () => status } });
    await settle(el);
    expect(row(el, "https")!.value).toBe("Off");
    const seen: string[] = [];
    el.addEventListener("open-sheet", (e) => seen.push((e as CustomEvent<string>).detail));
    (row(el, "https")!.shadowRoot!.querySelector("button") as HTMLElement).click();
    expect(seen).toEqual(["https"]);
  });

  it("HTTPS row has no value when the server can't say", async () => {
    const el = await mount({ state: household(), httpsApi: { httpsStatus: async () => { throw new Error("404"); } } });
    await settle(el);
    expect(row(el, "https")!.value).toBeFalsy();
  });

  it("no phones group without pairing", async () => {
    const el = await mount({ state: household(), pairing: false });
    expect(row(el, "pair-phone")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("Phones");
  });
});
