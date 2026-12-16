import { afterEach, describe, expect, it, vi } from "vitest";
const flags = vi.hoisted(() => ({ relay: false }));
vi.mock("../src/spotify-setup", async (orig) => ({
  ...(await orig<typeof import("../src/spotify-setup")>()),
  get RELAY_ENABLED() { return flags.relay; },
}));
import type { MusicProvider } from "@roomencore/client";
import "../src/views/accounts-view";
import type { AccountsView } from "../src/views/accounts-view";

const openDev = async () => {
  const el = document.querySelector("re-accounts") as AccountsView;
  [...el.shadowRoot!.querySelectorAll("button")].find((b) => b.textContent === "Use your own developer app")!.click();
  await el.updateComplete;
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const prov = (id: string, name: string, status: MusicProvider["status"]): MusicProvider =>
  ({ id, name, status, capabilities: [], library_kinds: [] });

function fakeApi(list: MusicProvider[]) {
  return {
    providers: vi.fn(async () => list),
    connect: vi.fn(async (_p: string, _b?: Record<string, unknown>) => ({ step: "done" as const })),
    completeConnect: vi.fn(async (_p: string, _b: Record<string, unknown>) => ({ step: "done" as const })),
    disconnect: vi.fn(async () => {}),
    removeService: vi.fn(async (_id: number) => {}),
  };
}

async function mount(list: MusicProvider[], canEdit = true) {
  const api = fakeApi(list);
  const el = document.createElement("re-accounts") as AccountsView;
  el.api = api as never; el.canEdit = canEdit;
  document.body.append(el);
  el.open = true;
  await el.updateComplete; await tick(); await el.updateComplete;
  const q = <T extends Element>(s: string) => el.shadowRoot!.querySelector<T>(s);
  const button = (label: string) => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")]
    .find((b) => b.textContent!.trim() === label);
  const settle = async () => { await tick(); await el.updateComplete; await tick(); await el.updateComplete; };
  return { el, api, q, button, settle };
}

afterEach(() => { flags.relay = false; document.body.innerHTML = ""; localStorage.clear(); vi.restoreAllMocks(); });

describe("<re-accounts>", () => {
  it("lists each provider with its status", async () => {
    const { el } = await mount([prov("apple", "Apple Music", "connected"), prov("spotify", "Spotify", "not_connected")]);
    const text = el.shadowRoot!.textContent!;
    expect(text).toContain("Apple Music");
    expect(text).toContain("Connected");
    expect(text).toContain("Not connected");
  });

  it("asks for one saved favourite when Sonos can't play from a connected account", async () => {
    const { el } = await mount([
      { ...prov("apple", "Apple Music", "connected"), sonos_account: false },
      { ...prov("spotify", "Spotify", "connected"), sonos_account: true },
      { ...prov("tunein", "TuneIn", "connected"), sonos_account: null }]);
    const hints = [...el.shadowRoot!.querySelectorAll(".hint")].map((h) => h.textContent!);
    expect(hints.filter((h) => h.includes("favourite in the Sonos app"))).toEqual([
      expect.stringContaining("Apple Music")]);
  });

  it("shows both Spotify options, each with what it gives", async () => {
    const { el, button } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    const text = el.shadowRoot!.textContent!;
    expect(button("Link via Sonos")).toBeTruthy();
    expect(text).toContain("Use your own developer app");
    expect(text).toContain("Search, and playlists, albums and liked songs that play whole. No playlist editing, no opening Spotify playlists to their tracks, no saving, no recent plays.");
    expect(text).toContain("Full Spotify: open and edit your playlists, liked songs, save from the player and recently played, on top of everything the Sonos link gives.");
    const links = [...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>("a")];
    expect(links.map((a) => a.href)).toEqual([
      "https://github.com/ErlendLarsen/RoomEncore/blob/main/docs/guides/spotify-developer-app.md",
      "https://developer.spotify.com/dashboard"]);
    expect(links.every((a) => a.target === "_blank" && a.rel.includes("noopener"))).toBe(true);
  });

  it("no longer asks to disconnect first, and offers the developer app after a Sonos-only link", async () => {
    const { el, q, button } = await mount([{ ...prov("spotify", "Spotify", "connected"), own_app: false }]);
    await openDev();
    expect(el.shadowRoot!.textContent).not.toContain("disconnect first");
    expect(q("input[name=client-id]")).not.toBeNull();
    expect(button("Disconnect")).toBeTruthy();
  });

  it("hides the developer-app option once the own app is signed in", async () => {
    const { q, button } = await mount([{ ...prov("spotify", "Spotify", "connected"), own_app: true }]);
    expect(q("input[name=client-id]")).toBeNull();
    expect(button("Disconnect")).toBeTruthy();
  });

  it("sends paste mode and origin while the relay is off, and shows only the paste address", async () => {
    const { el, api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    api.connect.mockResolvedValueOnce({ step: "paste_url", url: "https://accounts.example/a" } as never);
    vi.spyOn(window, "open").mockReturnValue(null);
    expect(el.shadowRoot!.textContent).toContain("http://127.0.0.1:8585/callback");
    expect(el.shadowRoot!.textContent).not.toContain("erlendlarsen.github.io");
    q<HTMLInputElement>("input[name=client-id]")!.value = "abc";
    button("Continue")!.click();
    await settle();
    expect(api.connect).toHaveBeenCalledWith("spotify", { client_id: "abc", mode: "paste", origin: location.origin });
  });

  it("sends relay mode when the relay is on, lists the relay address first, and can fall back to paste", async () => {
    flags.relay = true;
    const { el, api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    vi.spyOn(window, "open").mockReturnValue(null);
    const text = el.shadowRoot!.textContent!;
    expect(text.indexOf("erlendlarsen.github.io")).toBeGreaterThan(-1);
    expect(text.indexOf("erlendlarsen.github.io")).toBeLessThan(text.indexOf("127.0.0.1:8585"));
    q<HTMLInputElement>("input[name=client-id]")!.value = "abc";
    button("Continue")!.click();
    await settle();
    expect(api.connect).toHaveBeenLastCalledWith("spotify", { client_id: "abc", mode: "relay", origin: location.origin });
    await el.updateComplete;
    button("Trouble signing in? Use paste instead")!.click();
    await settle();
    expect(api.connect).toHaveBeenLastCalledWith("spotify", { client_id: "abc", mode: "paste", origin: location.origin });
  });

  it("waits on a relay sign-in, can fall back to paste, and can be cancelled", async () => {
    flags.relay = true;
    vi.spyOn(window, "open").mockReturnValue(null);
    const { el, api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    api.connect.mockResolvedValue({ step: "paste_url", url: "https://accounts.example/a" } as never);
    q<HTMLInputElement>("input[name=client-id]")!.value = "abc";
    button("Continue")!.click();
    await settle();
    expect(button("I've approved it")).toBeTruthy();
    expect(q("input[name=redirect-url]")).toBeNull();
    button("Cancel")!.click();
    await settle();
    expect(button("Continue")).toBeTruthy();
    expect(button("I've approved it")).toBeUndefined();
    q<HTMLInputElement>("input[name=client-id]")!.value = "abc";
    button("Continue")!.click();
    await settle();
    button("Trouble signing in? Use paste instead")!.click();
    await settle();
    expect(api.connect).toHaveBeenLastCalledWith("spotify", { client_id: "abc", mode: "paste", origin: location.origin });
    expect(q("input[name=redirect-url]")).not.toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("I've approved it");
  });

  it("copies an address with the copy button", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { el, q, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    const copy = q<HTMLButtonElement>("button[aria-label='Copy http://127.0.0.1:8585/callback']")!;
    copy.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith("http://127.0.0.1:8585/callback");
    expect(copy.textContent).toContain("Copied");
    expect(el.shadowRoot!.textContent).toContain("developer.spotify.com/dashboard");
  });

  it("explains which address to paste for a developer app", async () => {
    const { el, api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    api.connect.mockResolvedValueOnce({ step: "paste_url", url: "https://accounts.spotify.test" } as never);
    vi.spyOn(window, "open").mockReturnValue(null);
    q<HTMLInputElement>("input[name=client-id]")!.value = "abc";
    button("Continue")!.click();
    await settle();
    expect(el.shadowRoot!.textContent).toContain("127.0.0.1");
  });

  it("takes the Apple token in a password field, sends it, and forgets it", async () => {
    const setItem = vi.spyOn(localStorage, "setItem");
    const { api, q, button, settle } = await mount([prov("apple", "Apple Music", "not_connected")]);
    const field = q<HTMLInputElement>("input[name=apple-token]")!;
    expect(field.type).toBe("password");
    expect(field.autocomplete).toBe("off");
    field.value = "secret-token";
    field.dispatchEvent(new Event("input"));
    button("Connect")!.click();
    await settle();
    expect(api.connect).toHaveBeenCalledWith("apple", { user_token: "secret-token" });
    expect(q<HTMLInputElement>("input[name=apple-token]")?.value ?? "").toBe("");
    for (const [, v] of setItem.mock.calls) expect(v).not.toContain("secret-token");
    for (let i = 0; i < localStorage.length; i++) {
      expect(localStorage.getItem(localStorage.key(i)!)).not.toContain("secret-token");
    }
  });

  it("clears the Apple field even when the token is refused", async () => {
    const { api, q, button, settle, el } = await mount([prov("apple", "Apple Music", "not_connected")]);
    api.connect.mockRejectedValueOnce(new Error("no"));
    const field = q<HTMLInputElement>("input[name=apple-token]")!;
    field.value = "bad"; field.dispatchEvent(new Event("input"));
    button("Connect")!.click();
    await settle();
    expect(q<HTMLInputElement>("input[name=apple-token]")!.value).toBe("");
    expect(el.shadowRoot!.querySelector("[role=alert]")).not.toBeNull();
  });

  it("shows a reconnect banner for an account that needs it", async () => {
    const { q } = await mount([prov("spotify", "Spotify", "needs_reconnect")]);
    expect(q(".banner")!.textContent).toContain("Spotify");
    expect(q(".banner")!.textContent).toContain("reconnect");
  });

  it("has no banner when every account is fine", async () => {
    const { q } = await mount([prov("apple", "Apple Music", "connected")]);
    expect(q(".banner")).toBeNull();
  });

  it("links Spotify via Sonos: opens the login, then Done completes it", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as never);
    const { api, button, settle, el } = await mount([prov("spotify", "Spotify", "not_connected")]);
    api.connect.mockResolvedValueOnce({ step: "open_url", url: "https://link.example/x" } as never);
    const changed = vi.fn(); el.addEventListener("changed", changed);
    button("Link via Sonos")!.click();
    await settle();
    expect(api.connect).toHaveBeenCalledWith("spotify", {});
    expect(tab.location.href).toBe("https://link.example/x");
    button("Done – I've logged in")!.click();
    await settle();
    expect(api.completeConnect).toHaveBeenCalledWith("spotify", {});
    expect(changed).toHaveBeenCalled();
  });

  it("links Spotify with an own developer app: client id, then the pasted redirect URL", async () => {
    const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as never);
    const { api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
    await openDev();
    api.connect.mockResolvedValueOnce({ step: "paste_url", url: "https://accounts.example/auth" } as never);
    const id = q<HTMLInputElement>("input[name=client-id]")!;
    id.value = "abc123"; id.dispatchEvent(new Event("input"));
    button("Continue")!.click();
    await settle();
    expect(api.connect).toHaveBeenCalledWith("spotify", { client_id: "abc123", mode: "paste", origin: location.origin });
    expect(tab.location.href).toBe("https://accounts.example/auth");
    const back = q<HTMLInputElement>("input[name=redirect-url]")!;
    back.value = "http://127.0.0.1/cb?code=z"; back.dispatchEvent(new Event("input"));
    button("Finish")!.click();
    await settle();
    expect(api.completeConnect).toHaveBeenCalledWith("spotify", { redirect_url: "http://127.0.0.1/cb?code=z" });
  });

  it("disconnects a connected account", async () => {
    const { api, button, settle } = await mount([prov("apple", "Apple Music", "connected")]);
    button("Disconnect")!.click();
    await settle();
    expect(api.disconnect).toHaveBeenCalledWith("apple");
  });

  it("shows status only to non-admins", async () => {
    const { el } = await mount([prov("apple", "Apple Music", "not_connected"), prov("spotify", "Spotify", "connected")], false);
    expect(el.shadowRoot!.querySelectorAll("input").length).toBe(0);
    const labels = [...el.shadowRoot!.querySelectorAll("button")].map((b) => b.textContent!.trim());
    expect(labels).not.toContain("Disconnect");
    expect(labels).not.toContain("Connect");
  });
});

describe("<re-accounts> added services", () => {
  const svc = (status: MusicProvider["status"]): MusicProvider =>
    ({ ...prov("s303", "Cloud Tunes", status), service_id: 303, sonos_account: false });

  it("offers Remove, and no Disconnect or favourite hint, when connected", async () => {
    const { el, api, button, settle } = await mount([svc("connected")]);
    expect(button("Disconnect")).toBeUndefined();
    expect(button("Connect")).toBeUndefined();
    expect(el.shadowRoot!.textContent).not.toContain("favourite in the Sonos app");
    const changed = vi.fn();
    el.addEventListener("changed", changed);
    button("Remove")!.click();
    await settle();
    expect(api.removeService).toHaveBeenCalledWith(303);
    expect(changed).toHaveBeenCalled();
  });

  it.each([["not_connected", "Connect"], ["needs_reconnect", "Reconnect"]] as const)(
    "signs in from a %s row", async (status, label) => {
      const tab = { opener: {}, location: { href: "" }, close: vi.fn() };
      const open = vi.spyOn(window, "open").mockReturnValue(tab as never);
      const { api, button, settle } = await mount([svc(status)]);
      api.connect.mockResolvedValueOnce({ step: "open_url", url: "https://login.example/x" } as never);
      expect(button("Remove")).toBeTruthy();
      button(label)!.click();
      expect(open).toHaveBeenCalledWith("", "_blank");
      await settle();
      expect(api.connect).toHaveBeenCalledWith("s303", {});
      expect(tab.location.href).toBe("https://login.example/x");
      button("Done, I've logged in")!.click();
      await settle();
      expect(api.completeConnect).toHaveBeenCalledWith("s303", {});
    });

  it("can restart a waiting sign-in, and forgets it on Remove", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { api, button, settle } = await mount([svc("not_connected")]);
    api.connect.mockResolvedValue({ step: "open_url", url: "https://login.example/x" } as never);
    button("Connect")!.click();
    await settle();
    open.mockClear();
    button("Connect")!.click(); // the tab was closed
    await settle();
    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(api.connect).toHaveBeenCalledTimes(2);
    button("Remove")!.click();
    await settle();
    expect(button("Done, I've logged in")).toBeUndefined();
  });

  it("gives non-admins no controls, and admins an Add a service button", async () => {
    const guest = await mount([svc("not_connected")], false);
    expect(guest.button("Remove")).toBeUndefined();
    expect(guest.button("Connect")).toBeUndefined();
    expect(guest.button("Add a service")).toBeUndefined();
    document.body.innerHTML = "";
    const admin = await mount([svc("connected")]);
    const asked = vi.fn();
    admin.el.addEventListener("add-service", asked);
    admin.button("Add a service")!.click();
    expect(asked).toHaveBeenCalled();
  });
});
