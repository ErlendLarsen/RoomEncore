import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreEvent } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { TOKEN_KEY } from "../src/pairing";
import { LOCK_ATTR } from "../src/scroll-lock";
import { group, household, storeWith } from "./fixtures";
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

  it("drops the scroll lock and closes layers when the token is refused", async () => {
    const el = await mount();
    const store = fakeStore();
    el.attach(store as never);
    (el as unknown as { sheet: string }).sheet = "settings";
    await el.updateComplete;
    expect(el.hasAttribute(LOCK_ATTR)).toBe(true);
    store.fire({ type: "auth_required" });
    await el.updateComplete;
    expect(el.hasAttribute(LOCK_ATTR)).toBe(false);
    expect(el.hasAttribute("app-scroll")).toBe(false); // pairing scrolls the document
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
  it("closing the queue opened from now playing returns to the player", async () => {
    const el = await mount();
    localStorage.setItem(TOKEN_KEY, "t");
    el.attach(fakeStore() as never);
    const sheet = el as unknown as { sheet: string };
    sheet.sheet = "player";
    await el.updateComplete;
    const root = el.shadowRoot!;
    root.querySelector("re-now-playing")!.dispatchEvent(new CustomEvent("queue", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(sheet.sheet).toBe("queue");
    root.querySelector("re-queue")!.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(sheet.sheet).toBe("player");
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
  const locked = () => document.querySelector("re-app")?.hasAttribute(LOCK_ATTR) ?? false;
  async function shell(setup?: (el: AppRoot) => void) {
    const el = document.createElement("re-app") as AppRoot;
    setup?.(el);
    document.body.append(el);
    localStorage.setItem(TOKEN_KEY, "t");
    el.attach(fakeStore() as never);
    await el.updateComplete;
    return el as unknown as Omit<AppRoot, "sheet" | "pages"> & { sheet: string; pages: unknown[] };
  }

  it("is its own scroller, so the document never scrolls", async () => {
    const el = await shell();
    expect(el.hasAttribute("app-scroll")).toBe(true);
    const css = (el.constructor as typeof AppRoot).styles.map((s) => (s as { cssText: string }).cssText).join("\n");
    const host = css.match(/:host\(\[app-scroll\]\) \{([^}]*)\}/)?.[1] ?? "";
    expect(host).toMatch(/height: 100dvh/);
    expect(host).toMatch(/overflow-y: auto/);
    expect(host).toMatch(/overscroll-behavior: contain/);
    expect(css).toMatch(/:host\(\[data-re-lock\]\) \{[^}]*overflow: hidden/);
  });

  it("is not its own scroller when embedded or as a guest page", async () => {
    const el = await shell((e) => { e.embedded = true; e.house = true; });
    expect(el.hasAttribute("app-scroll")).toBe(false);
    el.remove();
    history.replaceState(null, "", "/party");
    const guest = await mount();
    history.replaceState(null, "", "/");
    expect(guest.hasAttribute("app-scroll")).toBe(false);
  });

  it("a new tab starts at the top; Back from a pushed page keeps the position", async () => {
    const el = await shell();
    const nav = () => el.shadowRoot!.querySelectorAll<HTMLElement>("nav button");
    el.scrollTop = 300;
    el.pages = [ALBUM]; await el.updateComplete;
    el.pages = []; await el.updateComplete;
    expect(el.scrollTop).toBe(300);
    nav()[1]!.click(); await el.updateComplete;
    expect(el.scrollTop).toBe(0);
  });

  it("focuses its content so the keyboard scrolls, on load and after a tab change, without taking it from a field", async () => {
    const el = await shell();
    const main = () => el.shadowRoot!.querySelector("main")!;
    const active = () => el.shadowRoot!.activeElement;
    expect(main().getAttribute("tabindex")).toBe("-1");
    expect(active()).toBe(main());
    const nav = el.shadowRoot!.querySelectorAll<HTMLElement>("nav button")[1]!;
    nav.focus(); nav.click(); await el.updateComplete;
    expect(active()).toBe(main());
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    el.shadowRoot!.querySelector<HTMLElement>("nav button")!.click(); await el.updateComplete;
    expect(document.activeElement).toBe(input);
    const css = (el.constructor as typeof AppRoot).styles.map((s) => (s as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/main:focus[^{]*\{[^}]*outline: none/);
  });

  it("takes no focus when embedded", async () => {
    const el = await shell((e) => { e.embedded = true; e.house = true; });
    expect(el.shadowRoot!.querySelector("main")!.hasAttribute("tabindex")).toBe(false);
    expect(el.shadowRoot!.activeElement).toBeNull();
  });

  it("hides every pushed layer but the top one", async () => {
    const el = await shell();
    const covered = () => [...el.shadowRoot!.querySelectorAll(".push")].map((p) => p.hasAttribute("data-covered"));
    (el as unknown as { searching: boolean }).searching = true; await el.updateComplete;
    expect(covered()).toEqual([false]);
    el.pages = [ALBUM, { ...ALBUM }]; await el.updateComplete;
    expect(covered()).toEqual([true, true, false]);
    el.pages = el.pages.slice(0, 1); await el.updateComplete;
    expect(covered()).toEqual([true, false]);
    el.pages = []; await el.updateComplete;
    expect(covered()).toEqual([false]);
    const css = (el.constructor as typeof AppRoot).styles.map((s) => (s as { cssText: string }).cssText).join("\n");
    expect(css).toMatch(/\.push\[data-covered\][^{]*\{[^}]*visibility: hidden/);
  });

  it("locks the scroller while a sheet is open and unlocks on close", async () => {
    const el = await shell();
    expect(locked()).toBe(false);
    el.sheet = "settings"; await el.updateComplete;
    expect(locked()).toBe(true);
    el.sheet = "none"; await el.updateComplete;
    expect(locked()).toBe(false);
  });

  it("locks while a pushed page is open, and stays locked when a sheet over it closes", async () => {
    const el = await shell();
    el.pages = [ALBUM]; await el.updateComplete;
    expect(locked()).toBe(true);
    el.sheet = "player"; await el.updateComplete;
    el.sheet = "none"; await el.updateComplete;
    expect(locked()).toBe(true);
    el.pages = []; await el.updateComplete;
    expect(locked()).toBe(false);
  });

  it("locks while the full-screen Search page is open", async () => {
    const el = await shell();
    (el as unknown as { searching: boolean }).searching = true; await el.updateComplete;
    expect(locked()).toBe(true);
    (el as unknown as { searching: boolean }).searching = false; await el.updateComplete;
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

describe("<re-app> player menu", () => {
  it("no longer listens for playing-more", async () => {
    const el = await mount();
    el.dispatchEvent(new CustomEvent("playing-more", { detail: { title: "x", group_id: "LR", queue_position: 0 }, bubbles: true, composed: true }));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("re-item-menu")?.hasAttribute("open") ?? false).toBe(false);
  });
});

describe("<re-app> full-screen search", () => {
  const album = { id: "a1", title: "Abbey Road", subtitle: "The Beatles", art_url: null, kind: "album", service: "Sonos", uri: "x-rincon-cpcontainer:1", metadata: null, queueable: true };
  async function mountWithApi() {
    const el = await mount();
    const api = { searchAll: vi.fn(async () => []), providers: vi.fn(async () => []) };
    el.attach(await storeWith(household()) as never, null, api as never);
    await el.updateComplete;
    return el;
  }
  const $ = (el: AppRoot, s: string) => el.shadowRoot!.querySelector(s);
  const click = async (el: AppRoot, s: string) => { ($(el, s) as HTMLElement).click(); await el.updateComplete; };
  const layer = (el: AppRoot) => $(el, ".push[data-search]") as HTMLElement | null;
  const dest = (el: AppRoot, label: string) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav button")].find((b) => b.textContent!.trim() === label)!;

  it("the search button opens a full-screen page", async () => {
    const el = await mountWithApi();
    await click(el, "[data-open-search]");
    expect(layer(el)).not.toBeNull();
    expect(layer(el)!.querySelector("re-search-page")).not.toBeNull();
  });

  it("back closes it and returns to the same tab", async () => {
    const el = await mountWithApi();
    dest(el, "Library").click();
    await el.updateComplete;
    await click(el, "[data-open-search]");
    layer(el)!.querySelector("re-search-page")!.dispatchEvent(new CustomEvent("back"));
    await el.updateComplete;
    expect(layer(el)).toBeNull();
    expect(dest(el, "Library").getAttribute("aria-current")).toBe("page");
  });

  it("a result opens over search and back returns to it", async () => {
    const el = await mountWithApi();
    await click(el, "[data-open-search]");
    const model = (el as unknown as { search: { query: string; setQuery(q: string): void } }).search;
    model.setQuery("abbey");
    layer(el)!.querySelector("re-search-page")!.shadowRoot!.querySelector("re-search")!
      .dispatchEvent(new CustomEvent("open", { detail: album, bubbles: true, composed: true }));
    await el.updateComplete;
    expect(layer(el)).not.toBeNull();
    expect($(el, "re-album")).not.toBeNull();
    expect(layer(el)!.hasAttribute("inert")).toBe(true);
    $(el, "re-album")!.dispatchEvent(new CustomEvent("back"));
    await el.updateComplete;
    expect($(el, "re-album")).toBeNull();
    expect(layer(el)!.hasAttribute("inert")).toBe(false);
    expect(model.query).toBe("abbey");
  });

  it("switching tab closes search", async () => {
    const el = await mountWithApi();
    await click(el, "[data-open-search]");
    dest(el, "Library").click();
    await el.updateComplete;
    expect(layer(el)).toBeNull();
  });

  it("showSpeaker closes search", async () => {
    const el = await mountWithApi();
    await click(el, "[data-open-search]");
    el.showSpeaker("Kitchen");
    await el.updateComplete;
    expect(layer(el)).toBeNull();
  });
});

describe("<re-app> artist page", () => {
  const artist = { ref: "spotify:artist:ar1", kind: "artist", title: "Ada", playable: false, browsable: true, editable: false, provider: "spotify" };
  const release = { ...artist, ref: "spotify:album:a1", kind: "album", title: "Album", playable: true };
  const $ = (el: AppRoot, s: string) => el.shadowRoot!.querySelector(s);
  const settle = async (el: AppRoot) => { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };

  async function mountWith(capabilities: string[]) {
    const el = await mount();
    const api = {
      providers: vi.fn(async () => [{ id: "spotify", capabilities }, { id: "apple", capabilities: ["search"] }]),
      artist: vi.fn(async () => ({ artist, top: [], sections: [{ title: "Albums", items: [release] }] })),
      item: vi.fn(async () => release), children: vi.fn(async () => ({ items: [], next: null })),
      searchAll: vi.fn(async () => []),
    };
    el.attach(await storeWith(household()) as never, null, api as never);
    await el.updateComplete;
    return { el, api };
  }
  const openFrom = async (el: AppRoot, selector: string, detail: unknown) => {
    $(el, selector)!.dispatchEvent(new CustomEvent("open", { detail, bubbles: true, composed: true }));
    await settle(el);
  };

  it("opens a Spotify artist as the artist page", async () => {
    const { el } = await mountWith(["search", "links"]);
    await openFrom(el, "main", artist);
    expect($(el, "re-artist")).not.toBeNull();
    expect($(el, "re-music-detail")).toBeNull();
  });

  it("keeps the old detail page for an Apple artist, and for Spotify without the Sonos link", async () => {
    const { el } = await mountWith(["search"]);
    for (const item of [{ ...artist, ref: "apple:artist:1", provider: "apple" }, artist]) {
      await openFrom(el, "main", item);
      expect($(el, "re-artist")).toBeNull();
      expect($(el, "re-music-detail")).not.toBeNull();
    }
  });

  it("opens an Apple catalog artist as the artist page, a library artist as the detail page", async () => {
    const { el, api } = await mountWith([]);
    api.providers.mockResolvedValue([{ id: "apple", capabilities: ["links"] }]);
    await openFrom(el, "main", { ...artist, ref: "apple:artist:r.AbC", provider: "apple" });
    expect($(el, "re-artist")).toBeNull();
    expect($(el, "re-music-detail")).not.toBeNull();
    await openFrom(el, "main", { ...artist, ref: "apple:artist:1", provider: "apple" });
    expect($(el, "re-artist")).not.toBeNull();
  });

  it("Back from a release returns to the same artist page", async () => {
    const { el, api } = await mountWith(["links"]);
    await openFrom(el, "main", artist);
    const page = $(el, "re-artist")!;
    await openFrom(el, "re-artist", release);
    expect($(el, "re-music-detail")).not.toBeNull();
    expect(page.closest(".push")!.hasAttribute("inert")).toBe(true);
    $(el, "re-music-detail")!.dispatchEvent(new CustomEvent("back"));
    await settle(el);
    expect($(el, "re-music-detail")).toBeNull();
    expect($(el, "re-artist")).toBe(page);
    expect(page.closest(".push")!.hasAttribute("inert")).toBe(false);
    expect(api.artist).toHaveBeenCalledTimes(1);
    page.dispatchEvent(new CustomEvent("back"));
    await settle(el);
    expect($(el, ".push")).toBeNull();
  });

  it("drops the artist when another tab is chosen before the answer", async () => {
    const { el } = await mountWith(["links"]);
    $(el, "main")!.dispatchEvent(new CustomEvent("open", { detail: artist }));
    (el as unknown as { tab: string }).tab = "library";
    await settle(el);
    expect($(el, ".push")).toBeNull();
  });
});

describe("<re-app> Discover and System routes", () => {
  async function mountStore() {
    const el = await mount();
    el.attach(await storeWith(household()) as never);
    await el.updateComplete;
    return el;
  }
  const $ = (el: AppRoot, s: string) => el.shadowRoot!.querySelector(s);
  const go = async (el: AppRoot, label: string) => {
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav button")].find((b) => b.textContent!.trim() === label)!.click();
    await el.updateComplete;
  };

  it("the Discover tab shows the Discover page", async () => {
    const el = await mountStore();
    await go(el, "Discover");
    expect($(el, "re-discover")).not.toBeNull();
    expect($(el, "re-placeholder")).toBeNull();
  });

  it("the System tab shows the System page", async () => {
    const el = await mountStore();
    await go(el, "System");
    expect($(el, "re-system")).not.toBeNull();
    expect($(el, "re-placeholder")).toBeNull();
  });

  it("System rows open the matching sheets", async () => {
    const el = await mountStore();
    await go(el, "System");
    const sys = $(el, "re-system")!;
    const tags: Record<string, string> = { accounts: "re-accounts", settings: "re-settings", automations: "re-automations",
      party: "re-party-sheet", "pair-phone": "re-pair-phone", group: "re-group-sheet" };
    for (const [detail, tag] of Object.entries(tags)) {
      sys.dispatchEvent(new CustomEvent("open-sheet", { detail, bubbles: true, composed: true }));
      await el.updateComplete;
      expect(($(el, tag) as HTMLElement & { open: boolean }).open, detail).toBe(true);
    }
  });

  it("Edit Home opens Settings at the Home group", async () => {
    const el = await mountStore();
    const settings = $(el, "re-settings") as HTMLElement & { open: boolean; showGroup: (n: string) => Promise<void> };
    const show = vi.spyOn(settings, "showGroup").mockResolvedValue();
    $(el, "re-home")!.dispatchEvent(new CustomEvent("edit-home", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(show).toHaveBeenCalledWith("home"));
    expect(settings.open).toBe(true);
  });

  it("the HA card has no Edit Home", async () => {
    const el = document.createElement("re-app") as AppRoot;
    el.embedded = true;
    document.body.append(el);
    await el.updateComplete;
    el.attach(await storeWith(household()) as never);
    await el.updateComplete;
    const home = $(el, "re-home") as HTMLElement & { updateComplete: Promise<boolean> };
    await home.updateComplete;
    expect(home.shadowRoot!.querySelector("[data-edit-home]")).toBeNull();
  });

  it("Discover's services row opens Music accounts", async () => {
    const el = await mountStore();
    await go(el, "Discover");
    $(el, "re-discover")!.dispatchEvent(new CustomEvent("browse-services", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(($(el, "re-accounts") as HTMLElement & { open: boolean }).open).toBe(true);
  });

  it("the tabs read Home, Library, Discover, System", async () => {
    const el = await mountStore();
    const names = [...el.shadowRoot!.querySelectorAll("nav button")].map((b) => b.textContent!.trim());
    expect(names).toEqual(["Home", "Library", "Discover", "System"]);
  });
});

describe("<re-app> HTTPS row", () => {
  const status = { state: "off" as const, problem: null, names: [], expires: null, address: null, public_url_covered: null, port_mismatch: false, dns: null };

  /** Every api call but httpsStatus stays pending. */
  async function system(embedded = false) {
    const httpsStatus = vi.fn(async () => status);
    const health = vi.fn(async () => ({ https_url: "https://roomencore.example.com" }));
    const api = new Proxy({ httpsStatus, health } as Record<string, unknown>, {
      get: (t, k: string) => k === "then" || k.startsWith("_") ? undefined : // not a thenable or a lit directive
       (t[k] ??= () => new Promise(() => {})),
    });
    const el = document.createElement("re-app") as AppRoot;
    el.embedded = embedded;
    document.body.append(el);
    const store = fakeStore();
    el.attach(store as never, null, api as never);
    await el.updateComplete;
    [...el.shadowRoot!.querySelectorAll<HTMLElement>("nav button")].find((b) => b.textContent!.trim() === "System")!.click();
    await el.updateComplete;
    return { el, store, httpsStatus, health };
  }

  it("reads the address and the status again after a settings change and a reconnect", async () => {
    const { el, store, httpsStatus, health } = await system();
    const link = () => (el as unknown as { httpsUrl: string | null }).httpsUrl;
    const renamed = (name: string) => health.mockResolvedValue({ https_url: name });
    await vi.waitFor(() => expect(httpsStatus).toHaveBeenCalledTimes(1));
    renamed("https://a.example.com");
    store.fire({ type: "settings_changed" } as StoreEvent); // the public address is a setting
    await vi.waitFor(() => expect(link()).toBe("https://a.example.com"));
    await vi.waitFor(() => expect(httpsStatus).toHaveBeenCalledTimes(2));
    renamed("https://b.example.com");
    store.status = "reconnecting"; store.fire({ type: "change" } as StoreEvent);
    store.status = "open"; store.fire({ type: "change" } as StoreEvent);
    await vi.waitFor(() => expect(link()).toBe("https://b.example.com"));
    await vi.waitFor(() => expect(httpsStatus).toHaveBeenCalledTimes(3));
  });

  it("is left out when embedded in Home Assistant", async () => {
    const { el, httpsStatus } = await system(true);
    expect((el.shadowRoot!.querySelector("re-system") as HTMLElement & { httpsApi: unknown }).httpsApi).toBeNull();
    expect(httpsStatus).not.toHaveBeenCalled();
  });

  it("is asked again after the HTTPS sheet closes", async () => {
    const { el, httpsStatus } = await system();
    await vi.waitFor(() => expect(httpsStatus).toHaveBeenCalledTimes(1));
    el.shadowRoot!.querySelector("re-https")!.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(httpsStatus).toHaveBeenCalledTimes(2));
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
    const el = await mount();
    el.attach(fakeStore() as never);
    (el as unknown as { sheet: string }).sheet = "player";
    await el.updateComplete;
    const amb = el.shadowRoot!.querySelector(".ambient")!;
    expect(amb.parentNode).toBe(el.shadowRoot);
    expect(amb.closest(".stage")).toBeNull();
  });
});

describe("<re-app> View album and View artist", () => {
  const ref = "spotify:track:spotify:track:abc";
  const uri = "x-sonos-spotify:spotify%3Atrack%3Aabc?sid=9&flags=8232&sn=1";
  const base = { kind: "artist", title: "Ada", playable: false, browsable: true, editable: false, provider: "spotify" };
  const artist = { ...base, ref: "spotify:artist:ar1" };
  const album = { ...base, ref: "spotify:album:a1", kind: "album", title: "Album", playable: true };
  const song = { ...base, ref, kind: "track", title: "Song", playable: true, browsable: false };
  const favourite = { id: "f1", title: "Fav", subtitle: "", art_url: null, kind: "track", service: "Spotify", uri, metadata: null, queueable: true };
  const $ = (el: Element, s: string) => el.shadowRoot!.querySelector(s) as (HTMLElement & Record<string, any>) | null;
  const settle = async (el: AppRoot) => { await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };

  async function mountWith(capabilities = ["search", "links"]) {
    const el = await mount();
    const api = {
      providers: vi.fn(async () => [{ id: "spotify", capabilities }, { id: "apple", capabilities: ["search"] }]),
      links: vi.fn(async (): Promise<{ album: unknown; artist: unknown }> => ({ album, artist })),
      artist: vi.fn(async () => ({ artist, top: [], sections: [] })),
      item: vi.fn(async () => album), children: vi.fn(async () => ({ items: [], next: null })),
      radio: vi.fn(async () => ({ accepted: true })),
      searchAll: vi.fn(async () => []), queue: vi.fn(async () => ({ items: [], total: 0, version: 1 })),
    };
    const state = household(group({ track: { ...group().track!, uri } }));
    el.attach(await storeWith(state) as never, null, api as never);
    await settle(el);
    return { el, api };
  }
  const more = async (el: AppRoot, detail: unknown) => {
    $(el, "main")!.dispatchEvent(new CustomEvent("more", { detail, bubbles: true, composed: true }));
    await settle(el);
    return $(el, "re-item-menu")!.choices as string[];
  };
  const view = async (el: AppRoot, from: string, to: string) => {
    $(el, from)!.dispatchEvent(new CustomEvent("view-links", { detail: { ref, to }, bubbles: true, composed: true }));
    await settle(el);
  };
  const toast = (el: AppRoot) => $(el, "re-toast")!.message as string;
  const flags = (el: AppRoot) => [$(el, "re-now-playing")!.links, $(el, "re-queue")!.links];

  it("hands the player and queue the providers that have links", async () => {
    expect(flags((await mountWith()).el)).toEqual([["spotify"], ["spotify"]]);
    expect(flags((await mountWith(["search"])).el)).toEqual([[], []]);
  });

  it("keeps the same links array between renders", async () => {
    const { el } = await mountWith();
    const [before] = flags(el);
    el.requestUpdate();
    await settle(el);
    expect(flags(el)[0]).toBe(before);
  });

  it("offers an Apple song the three items only when apple has links, even signed out", async () => {
    const row = { ...favourite, service: "Apple Music", uri: "x-sonos-http:song%3a123.mp4?sid=204&sn=2" };
    const { el, api } = await mountWith();
    expect(await more(el, row)).not.toContain("album");
    const on = await mount();
    api.providers.mockResolvedValue([{ id: "apple", status: "not_connected", capabilities: ["links"] }] as never);
    on.attach(await storeWith(household()) as never, null, api as never);
    await settle(on);
    expect(await more(on, row)).toEqual(["play_now", "next", "end", "playlist", "album", "artist", "radio"]);
    expect(await more(on, song)).not.toContain("album"); // Spotify isn't linked
    api.links.mockResolvedValueOnce({ album: null, artist: null });
    on.dispatchEvent(new CustomEvent("view-links", { detail: { ref: "apple:track:123", to: "album" } }));
    await settle(on);
    expect(toast(on)).toBe("Apple Music doesn't name that for this song");
  });

  it("asks again when the music accounts change", async () => {
    const el = await mount();
    const store = fakeStore();
    let capabilities: string[] = [];
    const api = { providers: vi.fn(async () => [{ id: "spotify", capabilities }]) };
    el.attach(store as never, null, api as never);
    await settle(el);
    capabilities = ["links"];
    store.fire({ type: "music_accounts_changed" } as StoreEvent);
    await settle(el);
    expect($(el, "re-now-playing")!.links).toEqual(["spotify"]);
  });

  it("the item menu offers all three for a search row and a legacy favourite, only with links", async () => {
    const { el } = await mountWith();
    expect(await more(el, song)).toEqual(["play_now", "next", "end", "playlist", "album", "artist", "radio"]);
    expect(await more(el, favourite)).toEqual(["play_now", "next", "end", "playlist", "album", "artist", "radio"]);
    expect(await more(el, album)).not.toContain("album");
    const menu = $(el, "re-item-menu")!;
    await more(el, song);
    await menu.updateComplete;
    expect(menu.shadowRoot!.textContent).toContain("View album");
    expect(menu.shadowRoot!.textContent).toContain("View artist");
    expect(menu.shadowRoot!.textContent).toContain("Start Radio");
    const off = (await mountWith(["search"])).el;
    expect(await more(off, song)).not.toContain("artist");
    expect(await more(off, song)).not.toContain("radio");
    expect(await more(off, favourite)).not.toContain("album");
  });

  it("View album from an item menu over Search puts the album on top, and Back returns to Search", async () => {
    const { el, api } = await mountWith();
    el.openSearch();
    await el.updateComplete;
    $(el, ".push[data-search]")!.dispatchEvent(new CustomEvent("more", { detail: favourite, bubbles: true, composed: true }));
    await settle(el);
    $(el, "re-item-menu")!.dispatchEvent(new CustomEvent("choose", { detail: "album" }));
    await settle(el);
    expect(api.links).toHaveBeenCalledWith(ref);
    expect($(el, "re-item-menu")!.open).toBe(false);
    expect($(el, "re-music-detail")!.item).toEqual(album);
    $(el, "re-music-detail")!.dispatchEvent(new CustomEvent("back"));
    await settle(el);
    expect($(el, "re-music-detail")).toBeNull();
    expect($(el, ".push[data-search]")).not.toBeNull();
  });

  it("choosing from the full player closes it and shows the page", async () => {
    const { el } = await mountWith();
    (el as unknown as { sheet: string }).sheet = "player";
    await el.updateComplete;
    const player = $(el, "re-now-playing")!;
    await player.updateComplete;
    $(player, "[data-more]")!.click();
    await player.updateComplete;
    const menu = $(player, "re-player-menu")!;
    await menu.updateComplete;
    $(menu, "[data-menu=artist]")!.click();
    await settle(el);
    expect(player.open).toBe(false);
    expect($(el, "re-artist")!.item).toEqual(artist);
    expect($(el, "re-artist")!.closest(".push")!.hasAttribute("inert")).toBe(false);
  });

  it("from a queue sheet over a page, the new page is on top and Back returns to the one under it", async () => {
    const { el } = await mountWith();
    $(el, "main")!.dispatchEvent(new CustomEvent("open", { detail: album, bubbles: true, composed: true }));
    await settle(el);
    const below = $(el, "re-music-detail");
    (el as unknown as { sheet: string }).sheet = "queue";
    await el.updateComplete;
    await view(el, "re-queue", "artist");
    expect($(el, "re-queue")!.open).toBe(false);
    $(el, "re-artist")!.dispatchEvent(new CustomEvent("back"));
    await settle(el);
    expect($(el, "re-artist")).toBeNull();
    expect($(el, "re-music-detail")).toBe(below);
  });

  it("Start Radio from an item menu asks the selected group and says so", async () => {
    const { el, api } = await mountWith();
    await more(el, favourite);
    $(el, "re-item-menu")!.dispatchEvent(new CustomEvent("choose", { detail: "radio" }));
    await settle(el);
    expect(api.radio).toHaveBeenCalledWith(group().id, ref);
    expect(api.links).not.toHaveBeenCalled();
    expect($(el, "re-item-menu")!.open).toBe(false);
    expect(toast(el)).toBe("Starting radio");
  });

  it("Start Radio from the queue or the player leaves it open", async () => {
    const { el, api } = await mountWith();
    (el as unknown as { sheet: string }).sheet = "queue";
    await el.updateComplete;
    await view(el, "re-queue", "radio");
    expect(api.radio).toHaveBeenCalledWith(group().id, ref);
    expect($(el, "re-queue")!.open).toBe(true);
  });

  it("Start Radio with no speaker says to choose one", async () => {
    const el = await mount();
    const api = { providers: vi.fn(async () => []), radio: vi.fn() };
    el.attach(fakeStore() as never, null, api as never);
    el.dispatchEvent(new CustomEvent("view-links", { detail: { ref, to: "radio" } }));
    await settle(el);
    expect(toast(el)).toBe("Choose a speaker first");
    expect(api.radio).not.toHaveBeenCalled();
  });

  it("toasts when the radio can't start", async () => {
    const { el, api } = await mountWith();
    api.radio.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "not_supported" }));
    await view(el, "main", "radio");
    expect(toast(el)).toBe("There's no radio for this song");
    api.radio.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "service_error" }));
    await view(el, "main", "radio");
    expect(toast(el)).toBe("Couldn't start the radio. Try again.");
  });

  it("ignores a second Start Radio while one is in flight", async () => {
    const { el, api } = await mountWith();
    let done!: (v: { accepted: boolean }) => void;
    api.radio.mockImplementationOnce(() => new Promise<{ accepted: boolean }>((r) => { done = r; }));
    await view(el, "main", "radio");
    await view(el, "main", "radio");
    expect(api.radio).toHaveBeenCalledTimes(1);
    done({ accepted: true });
    await settle(el);
    await view(el, "main", "radio");
    expect(api.radio).toHaveBeenCalledTimes(2);
  });

  it("Start Radio with an expired link asks to relink", async () => {
    const { el, api } = await mountWith();
    api.radio.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "provider_auth_expired" }));
    (el as unknown as { sheet: string }).sheet = "player";
    await el.updateComplete;
    await view(el, "re-now-playing", "radio");
    expect((el as unknown as { sheet: string }).sheet).toBe("accounts");
  });

  it("toasts when Spotify names no target, and on failure; nothing opens", async () => {
    const { el, api } = await mountWith();
    api.links.mockResolvedValueOnce({ album: null, artist });
    await view(el, "main", "album");
    expect(toast(el)).toBe("Spotify doesn't name that for this song");
    api.links.mockRejectedValueOnce(new Error("boom"));
    await view(el, "main", "artist");
    expect(toast(el)).toBe("Couldn't load this. Try again.");
    expect($(el, ".push")).toBeNull();
  });

  it.each(["provider_auth_expired", "provider_not_connected"])("asks to relink on %s, and asks for the providers again", async (code) => {
    const { el, api } = await mountWith();
    api.links.mockRejectedValueOnce(Object.assign(new Error("x"), { code }));
    api.providers.mockResolvedValue([]);
    await view(el, "main", "artist");
    expect($(el, "re-accounts")!.open).toBe(true);
    expect($(el, ".push")).toBeNull();
    expect(flags(el)).toEqual([[], []]);
  });

  it("opens the accounts sheet when the pushed artist page needs a relink", async () => {
    const { el, api } = await mountWith();
    api.artist.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "provider_not_connected" }));
    await view(el, "main", "artist");
    await settle(el);
    expect($(el, "re-accounts")!.open).toBe(true);
    expect($(el, "re-artist")).not.toBeNull();
  });

  it("Back walks every page: artist, release, View artist", async () => {
    const { el } = await mountWith();
    $(el, "main")!.dispatchEvent(new CustomEvent("open", { detail: artist, bubbles: true, composed: true }));
    await settle(el);
    const first = $(el, "re-artist")!;
    first.dispatchEvent(new CustomEvent("open", { detail: album, bubbles: true, composed: true }));
    await settle(el);
    const release = $(el, "re-music-detail")!;
    await view(el, "re-queue", "artist");
    const all = () => [...el.shadowRoot!.querySelectorAll(".push")];
    expect(all()).toHaveLength(3);
    expect(all().map((p) => p.hasAttribute("inert"))).toEqual([true, true, false]);
    const back = async () => {
      all().at(-1)!.firstElementChild!.dispatchEvent(new CustomEvent("back"));
      await settle(el);
    };
    await back();
    expect($(el, "re-music-detail")).toBe(release);
    await back();
    expect($(el, "re-artist")).toBe(first);
    await back();
    expect(all()).toHaveLength(0);
  });

  it("learns the capability from the item menu's fetch after the first one failed", async () => {
    const el = await mount();
    const providers = vi.fn(async () => [{ id: "spotify", capabilities: ["links"] }]);
    providers.mockRejectedValueOnce(new Error("down"));
    el.attach(fakeStore() as never, null, { providers } as never);
    await settle(el);
    expect(flags(el)).toEqual([[], []]);
    expect(await more(el, song)).toContain("artist");
    expect(flags(el)).toEqual([["spotify"], ["spotify"]]);
  });

  it("asks for the providers again on reconnect", async () => {
    const el = await mount();
    const providers = vi.fn(async () => [{ id: "spotify", capabilities: ["links"] }]);
    providers.mockRejectedValueOnce(new Error("down"));
    const store = fakeStore();
    el.attach(store as never, null, { providers } as never);
    await settle(el);
    store.fire({ type: "change" }); // still open: nothing to ask
    expect(providers).toHaveBeenCalledTimes(1);
    store.status = "closed"; store.fire({ type: "change" });
    store.status = "open"; store.fire({ type: "change" });
    await settle(el);
    expect(providers).toHaveBeenCalledTimes(2);
    expect(flags(el)).toEqual([["spotify"], ["spotify"]]);
  });

  it("opens nothing when the user has moved on before the answer", async () => {
    const { el } = await mountWith();
    $(el, "main")!.dispatchEvent(new CustomEvent("view-links", { detail: { ref, to: "artist" }, bubbles: true, composed: true }));
    (el as unknown as { tab: string }).tab = "library";
    await settle(el);
    expect($(el, ".push")).toBeNull();
  });
});
