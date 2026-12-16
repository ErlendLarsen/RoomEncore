import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/spotify-callback";
import type { SpotifyCallback } from "../src/views/spotify-callback";
import "../src/app-root";

interface Call { method: string; url: string; auth: string | null; body: unknown }
function fakeFetch(status: number) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? "GET", url, auth: new Headers(init.headers).get("authorization"),
                 body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(status === 200 ? { step: "done" } : { error: "bad_request", detail: "no" }), { status });
  }) as typeof fetch;
  return { fn, calls };
}
const tick = async () => { await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < 5; i++) await Promise.resolve(); };

async function mount(status: number) {
  history.replaceState(null, "", "/spotify-callback?code=c1&state=s1");
  const href = location.href;
  const server = fakeFetch(status);
  const el = document.createElement("re-spotify-callback") as SpotifyCallback;
  el.baseUrl = "http://h";
  el.fetchFn = server.fn;
  document.body.append(el);
  await tick(); await el.updateComplete;
  return { el, server, href };
}
const text = (el: Element) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");

afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); localStorage.clear(); history.replaceState(null, "", "/"); });

describe("spotify callback", () => {
  it("finishes once with the full address and no token", async () => {
    const { el, server, href } = await mount(200);
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0]!.url).toBe("http://h/api/v1/music/spotify/finish");
    expect(server.calls[0]!.body).toEqual({ redirect_url: href });
    expect(server.calls[0]!.auth).toBeNull();
    expect(location.pathname).toBe("/");
    expect(text(el)).toContain("Spotify is linked");
  });

  it("shows the error text when it fails", async () => {
    const { el } = await mount(400);
    expect(text(el)).toContain("That sign-in didn't work. Start again from Music accounts.");
    expect(location.pathname).toBe("/");
  });

  it("app-root shows it at /spotify-callback without reading a token", async () => {
    localStorage.setItem("roomencore.token", "tok");
    history.replaceState(null, "", "/spotify-callback?code=c&state=s");
    vi.stubGlobal("fetch", fakeFetch(200).fn); // the app gives the view no fetchFn
    const app = document.createElement("re-app");
    document.body.append(app);
    await (app as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(app.shadowRoot!.querySelector("re-spotify-callback")).not.toBeNull();
    expect(app.shadowRoot!.querySelector("re-pairing")).toBeNull();
  });
});
