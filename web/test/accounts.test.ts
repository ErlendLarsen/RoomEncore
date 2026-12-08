import { afterEach, describe, expect, it, vi } from "vitest";
import type { MusicProvider } from "@roomencore/client";
import "../src/views/accounts-view";
import type { AccountsView } from "../src/views/accounts-view";

const tick = () => new Promise((r) => setTimeout(r, 0));
const prov = (id: string, name: string, status: MusicProvider["status"]): MusicProvider =>
  ({ id, name, status, capabilities: [], library_kinds: [] });

function fakeApi(list: MusicProvider[]) {
  return {
    providers: vi.fn(async () => list),
    connect: vi.fn(async (_p: string, _b?: Record<string, unknown>) => ({ step: "done" as const })),
    completeConnect: vi.fn(async (_p: string, _b: Record<string, unknown>) => ({ step: "done" as const })),
    disconnect: vi.fn(async () => {}),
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

afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); vi.restoreAllMocks(); });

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

  it("says to disconnect first to switch how a connected Spotify is linked", async () => {
    const { el } = await mount([prov("spotify", "Spotify", "connected")]);
    expect(el.shadowRoot!.textContent).toContain("disconnect first");
  });

  it("keeps the switch hint from users who can't edit", async () => {
    const { el } = await mount([prov("spotify", "Spotify", "connected")], false);
    expect(el.shadowRoot!.textContent).not.toContain("disconnect first");
  });

  it("explains which address to paste for a developer app", async () => {
    const { el, api, q, button, settle } = await mount([prov("spotify", "Spotify", "not_connected")]);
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
    api.connect.mockResolvedValueOnce({ step: "paste_url", url: "https://accounts.example/auth" } as never);
    const id = q<HTMLInputElement>("input[name=client-id]")!;
    id.value = "abc123"; id.dispatchEvent(new Event("input"));
    button("Continue")!.click();
    await settle();
    expect(api.connect).toHaveBeenCalledWith("spotify", { client_id: "abc123" });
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
