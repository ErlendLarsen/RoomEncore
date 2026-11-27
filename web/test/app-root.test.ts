import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreEvent } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { TOKEN_KEY } from "../src/pairing";
import { LOCK_ATTR } from "../src/scroll-lock";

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

afterEach(() => { document.documentElement.removeAttribute(LOCK_ATTR); document.body.innerHTML = ""; localStorage.clear(); vi.useRealTimers(); });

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

  it("drops the scroll lock and closes layers when the token is refused", async () => {
    const el = await mount();
    const store = fakeStore();
    el.attach(store as never);
    (el as unknown as { sheet: string }).sheet = "settings";
    await el.updateComplete;
    expect(document.documentElement.hasAttribute(LOCK_ATTR)).toBe(true);
    store.fire({ type: "auth_required" });
    await el.updateComplete;
    expect(document.documentElement.hasAttribute(LOCK_ATTR)).toBe(false);
    expect((el as unknown as { sheet: string }).sheet).toBe("none");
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

const ALBUM = { kind: "album", item: { id: "A1", title: "A", subtitle: null, art_url: null, kind: "album", service: "sonos", uri: "x-rincon-playlist:1", metadata: null, queueable: true } };

describe("<re-app> scroll lock (standalone)", () => {
  const locked = () => document.documentElement.hasAttribute(LOCK_ATTR);
  async function shell(setup?: (el: AppRoot) => void) {
    const el = document.createElement("re-app") as AppRoot;
    setup?.(el);
    document.body.append(el);
    localStorage.setItem(TOKEN_KEY, "t");
    el.attach(fakeStore() as never);
    await el.updateComplete;
    return el as unknown as Omit<AppRoot, "sheet" | "pushed"> & { sheet: string; pushed: unknown };
  }

  it("locks the document while a sheet is open and unlocks on close", async () => {
    const el = await shell();
    expect(locked()).toBe(false);
    el.sheet = "settings"; await el.updateComplete;
    expect(locked()).toBe(true);
    el.sheet = "none"; await el.updateComplete;
    expect(locked()).toBe(false);
  });

  it("locks while a pushed page is open, and stays locked when a sheet over it closes", async () => {
    const el = await shell();
    el.pushed = ALBUM; await el.updateComplete;
    expect(locked()).toBe(true);
    el.sheet = "player"; await el.updateComplete;
    el.sheet = "none"; await el.updateComplete;
    expect(locked()).toBe(true);
    el.pushed = null; await el.updateComplete;
    expect(locked()).toBe(false);
  });

  it("unlocks when removed with a sheet open", async () => {
    const el = await shell();
    el.sheet = "queue"; await el.updateComplete;
    el.remove();
    expect(locked()).toBe(false);
  });

  it("never locks the host page when embedded in Home Assistant", async () => {
    const el = await shell((e) => { e.embedded = true; e.house = true; });
    el.sheet = "player"; await el.updateComplete;
    expect(locked()).toBe(false);
  });

  it.each([false, true])("keeps the backdrop a fixed child of the shadow root, outside the stage (house=%s)", async (house) => {
    const el = await shell((e) => { e.house = house; });
    el.sheet = "player"; await el.updateComplete;
    const amb = el.shadowRoot!.querySelector(".ambient")!;
    expect(amb.parentNode).toBe(el.shadowRoot);
    expect(amb.closest(".stage")).toBeNull();
    const css = (el.constructor as typeof AppRoot).styles.map((s) => (s as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/\.ambient \{ position: fixed;/);
  });
});
