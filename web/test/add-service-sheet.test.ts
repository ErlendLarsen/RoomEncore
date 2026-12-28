import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogService } from "@roomencore/client";
import "../src/views/add-service-sheet";
import type { AddServiceSheet } from "../src/views/add-service-sheet";

const svc = (id: number, name: string, over: Partial<CatalogService> = {}): CatalogService =>
  ({ id, name, login: false, added: false, suggested: false, ...over });
const LIST = [svc(254, "Radio One", { suggested: true }), svc(303, "Cloud Tunes", { login: true }), svc(1, "Other", { added: true })];

const tick = () => new Promise((r) => setTimeout(r, 0));

async function mount(list = LIST, canEdit = true) {
  const api = {
    services: vi.fn(async () => list),
    addService: vi.fn(async (_id: number) => ({}) as never),
    connect: vi.fn(async (_p: string, _b?: Record<string, unknown>) => ({ step: "open_url" as const, url: "https://login.example/x" })),
    completeConnect: vi.fn(async (_p: string, _b: Record<string, unknown>) => ({ step: "done" as const })),
  };
  const el = document.createElement("re-add-service") as AddServiceSheet;
  el.api = api as never;
  el.canEdit = canEdit;
  const changed = vi.fn();
  el.addEventListener("changed", changed);
  document.body.append(el);
  el.open = true;
  const settle = async () => { for (let i = 0; i < 4; i++) { await tick(); await el.updateComplete; } };
  await settle();
  const rows = () => [...el.shadowRoot!.querySelectorAll("li")].map((li) => li.querySelector(".n")!.textContent);
  const row = (name: string) => [...el.shadowRoot!.querySelectorAll("li")].find((li) => li.querySelector(".n")!.textContent === name)!;
  const press = async (name: string) => { row(name).querySelector("button")!.click(); await settle(); };
  return { el, api, changed, rows, row, press, settle };
}

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

describe("<re-add-service>", () => {
  it("lists the catalogue in the server's order and filters it by name", async () => {
    const { el, rows, settle, row } = await mount();
    expect(rows()).toEqual(["Radio One", "Cloud Tunes", "Other"]);
    expect(row("Other").querySelector("button")).toBeNull();
    const input = el.shadowRoot!.querySelector("input")!;
    input.value = "cloud"; input.dispatchEvent(new Event("input"));
    await settle();
    expect(rows()).toEqual(["Cloud Tunes"]);
  });

  it("keeps one height and rises above an on-screen keyboard", async () => {
    const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
    vi.stubGlobal("visualViewport", vv);
    Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
    const { el } = await mount();
    const css = (el.constructor as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("");
    expect(css).toContain("height: min(calc(var(--card-h, 100dvh) * .8), calc(var(--vvh, 100dvh)");
    vv.height = window.innerHeight - 300;
    vv.dispatchEvent(new Event("resize"));
    expect(el.style.getPropertyValue("--kb")).toBe("300px");
    expect(el.style.getPropertyValue("--vvh")).toBe(`${vv.height}px`);
    vi.unstubAllGlobals();
  });

  it("adds a service without a sign-in", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { api, changed, press, row } = await mount();
    await press("Radio One");
    expect(api.addService).toHaveBeenCalledWith(254);
    expect(api.connect).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalled();
    expect(row("Radio One").textContent).toContain("Added");
  });

  it("opens the sign-in tab inside the tap, then finishes on Done", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(tab as never);
    const { api, changed, press, row } = await mount();
    row("Cloud Tunes").querySelector("button")!.click();
    expect(open).toHaveBeenCalledWith("", "_blank"); // before any await
    await new Promise((r) => setTimeout(r, 0));
    expect(api.connect).toHaveBeenCalledWith("s303", {});
    expect(tab.location.href).toBe("https://login.example/x");
    await new Promise((r) => setTimeout(r, 0));
    expect(row("Cloud Tunes").querySelector("button")!.textContent).toContain("Done, I've logged in");
    changed.mockClear();
    await press("Cloud Tunes");
    expect(api.completeConnect).toHaveBeenCalledWith("s303", {});
    expect(changed).toHaveBeenCalled();
    expect(row("Cloud Tunes").textContent).toContain("Added");
  });

  it("forgets a waiting sign-in once the service is no longer added", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    const { el, api, press, row, settle } = await mount();
    await press("Cloud Tunes");
    const reopen = async () => { el.open = false; await settle(); el.open = true; await settle(); };
    api.services.mockResolvedValueOnce(LIST.map((s) => (s.id === 303 ? { ...s, added: true } : s)));
    await reopen();
    expect(row("Cloud Tunes").textContent).toContain("Done, I've logged in");
    await reopen(); // removed in Music accounts meanwhile
    expect(row("Cloud Tunes").querySelector("button")!.textContent!.trim()).toBe("Add");
  });

  it("gives no add controls without edit rights", async () => {
    const { el, rows } = await mount(LIST, false);
    expect(rows()).toHaveLength(3);
    expect(el.shadowRoot!.querySelectorAll("li button")).toHaveLength(0);
  });

  it("says so when adding fails, and closes the empty tab", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as never);
    const { api, press, row } = await mount();
    api.addService.mockRejectedValueOnce(new Error("no"));
    await press("Cloud Tunes");
    expect(tab.close).toHaveBeenCalled();
    expect(row("Cloud Tunes").textContent).toContain("Couldn't add Cloud Tunes");
  });
});
