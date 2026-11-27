import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreEvent } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { TOKEN_KEY } from "../src/pairing";
import { APPEARANCE_KEY } from "../src/appearance";

function fakeStore() {
  let listener: (e: StoreEvent) => void = () => {};
  return {
    status: "open" as string, state: null, selectedGroupId: null,
    subscribe(fn: (e: StoreEvent) => void) { listener = fn; return () => {}; },
    stop: vi.fn(), start: vi.fn(async () => {}),
    fire(e: StoreEvent) { listener(e); },
  };
}

async function mount(): Promise<AppRoot> {
  const el = document.createElement("re-app") as AppRoot;
  document.body.append(el);
  await el.updateComplete;
  return el;
}

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); vi.useRealTimers(); });

describe("<re-app>", () => {
  it("toasts when Spotify falls back to playing through Sonos", async () => {
    const el = await mount();
    const store = fakeStore();
    el.attach(store as never);
    store.fire({ type: "notice", code: "spotify_fallback" });
    await el.updateComplete;
    const toast = el.shadowRoot!.querySelector("re-toast") as HTMLElement & { message: string };
    expect(toast.message).toContain("through Sonos");
  });

  it("reloads the Home shelves when settings change", async () => {
    const el = await mount();
    const store = fakeStore();
    el.attach(store as never);
    const load = vi.spyOn(el as unknown as { loadShelves: () => Promise<void> }, "loadShelves").mockResolvedValue();
    store.fire({ type: "settings_changed" } as StoreEvent);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("shows pairing when there is no token", async () => {
    const el = await mount();
    expect(el.shadowRoot!.querySelector("re-pairing")).not.toBeNull();
  });

  it("shows the guest page at /party, without reading a household token", async () => {
    localStorage.setItem(TOKEN_KEY, "household");
    history.replaceState(null, "", "/party");
    const el = await mount();
    history.replaceState(null, "", "/");
    expect(el.shadowRoot!.querySelector("re-guest-party")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("re-pairing")).toBeNull();
    expect(el.shadowRoot!.querySelector("nav")).toBeNull();
  });

  it("shows the shell with an attached store, and pairing again on auth_required", async () => {
    const el = await mount();
    localStorage.setItem(TOKEN_KEY, "old");
    const store = fakeStore();
    el.attach(store as never);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-pairing")).toBeNull();
    expect(el.shadowRoot!.querySelector("nav")).not.toBeNull();

    store.fire({ type: "auth_required" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-pairing")).not.toBeNull();
    expect(store.stop).toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it("shows the connection banner only after 2 s offline", async () => {
    vi.useFakeTimers();
    const el = await mount();
    const store = fakeStore();
    el.attach(store as never);
    store.status = "closed";
    store.fire({ type: "change" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[role=status]")).toBeNull();
    vi.advanceTimersByTime(2000);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[role=status]")).not.toBeNull();
    store.status = "open";
    store.fire({ type: "change" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[role=status]")).toBeNull();
  });

  it("fires roomencore-sheet once when the queue opens and once when it closes", async () => {
    const el = await mount();
    localStorage.setItem(TOKEN_KEY, "t");
    el.attach(fakeStore() as never);
    await el.updateComplete;
    const seen: boolean[] = [];
    el.addEventListener("roomencore-sheet", (e) => seen.push((e as CustomEvent<{ open: boolean }>).detail.open));
    (el as unknown as { sheet: string }).sheet = "queue";
    await el.updateComplete;
    (el as unknown as { sheet: string }).sheet = "none";
    await el.updateComplete;
    expect(seen).toEqual([true, false]);
  });

  it("the mini player's group event opens the group sheet", async () => {
    const el = await mount();
    localStorage.setItem(TOKEN_KEY, "t");
    el.attach(fakeStore() as never);
    (el as unknown as { tab: string }).tab = "search";
    await el.updateComplete;
    const mini = el.shadowRoot!.querySelector("re-mini-player")!;
    mini.dispatchEvent(new CustomEvent("group", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect((el as unknown as { sheet: string }).sheet).toBe("group");
  });
  it("claims a #pair= code from the URL, saves the token and connects", async () => {
    const connect = vi.spyOn(customElements.get("re-app")!.prototype as AppRoot, "connect").mockImplementation(() => {});
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ token: "tok" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchFn);
    history.replaceState(null, "", "/#pair=042137");
    await mount();
    await new Promise((r) => setTimeout(r, 0));
    expect(location.hash).toBe("");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${location.origin}/api/v1/pairing/claim`);
    expect(JSON.parse(init.body as string)).toEqual({ code: "042137" });
    expect(localStorage.getItem(TOKEN_KEY)).toBe("tok");
    expect(connect).toHaveBeenCalledWith("tok");
    connect.mockRestore(); vi.unstubAllGlobals();
  });

  it("shows pairing with a note when the #pair= code is refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 })));
    history.replaceState(null, "", "/#pair=000000");
    const el = await mount();
    await new Promise((r) => setTimeout(r, 0));
    await el.updateComplete;
    const view = el.shadowRoot!.querySelector("re-pairing") as HTMLElement & { notice: string };
    expect(view.notice).toContain("wrong or has expired");
    vi.unstubAllGlobals();
  });
});

describe("<re-app> backdrop", () => {
  const css = () => (customElements.get("re-app") as unknown as { styles: { cssText: string }[] }).styles.map((s) => s.cssText).join("\n");

  it("reflects artwork by default and plain when stored", async () => {
    expect((await mount()).getAttribute("backdrop")).toBe("artwork");
    document.body.innerHTML = "";
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain"}');
    expect((await mount()).getAttribute("backdrop")).toBe("plain");
  });

  it("follows appearance-change from Settings", async () => {
    const el = await mount();
    el.dispatchEvent(new CustomEvent("appearance-change", { detail: { background: "plain" }, bubbles: true, composed: true }));
    await el.updateComplete;
    expect(el.getAttribute("backdrop")).toBe("plain");
  });

  it("the HA panel (house) ignores the setting", async () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain"}');
    const el = document.createElement("re-app") as AppRoot;
    el.embedded = true; el.house = true;
    document.body.append(el); await el.updateComplete;
    el.dispatchEvent(new CustomEvent("appearance-change", { detail: { background: "plain" } }));
    await el.updateComplete;
    expect(el.hasAttribute("backdrop")).toBe(false);
  });

  it("plain uses house's flat backdrop but keeps glass blur", () => {
    expect(css()).toMatch(/:host\(\[backdrop="?plain"?\]\) \.ambient[^{]*\{[^}]*inset: 0;[^}]*filter: none/);
    expect(css()).toMatch(/:host\(\[backdrop="?plain"?\]\) \.ambient img[^{]*\{[^}]*display: none/);
    expect(css()).not.toMatch(/:host\(\[backdrop="?plain"?\]\)[^{.]*\{[^}]*--blur/);
  });

  it("plain keeps the backdrop a fixed child of the shadow root outside the stage while a sheet is open", async () => {
    localStorage.setItem(APPEARANCE_KEY, '{"background":"plain"}');
    localStorage.setItem(TOKEN_KEY, "t");
    const el = await mount();
    el.attach(fakeStore() as never);
    (el as unknown as { sheet: string }).sheet = "player";
    await el.updateComplete;
    const amb = el.shadowRoot!.querySelector(".ambient")!;
    expect(amb.parentNode).toBe(el.shadowRoot);
    expect(amb.closest(".stage")).toBeNull();
  });
});
