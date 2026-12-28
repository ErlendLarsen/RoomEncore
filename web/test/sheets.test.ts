import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/speaker-switcher";
import "../src/views/sleep-sheet";
import "../src/views/item-menu";
import "../src/views/player-menu";
import "../src/views/playlist-manage-sheet";
import "../src/views/playlist-sheet";
import "../src/views/services-sheet";
import "../src/views/accounts-view";
import "../src/views/automations-view";
import "../src/views/party-sheet";
import "../src/views/toast";

afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); });

type El = HTMLElement & { updateComplete: Promise<unknown> } & Record<string, unknown>;
async function make(tag: string, props: Record<string, unknown>) {
  const el = document.createElement(tag) as El;
  document.body.append(el);
  Object.assign(el, { open: true }, props);
  await el.updateComplete;
  return el;
}
const q = (el: El, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const text = (el: El) => el.shadowRoot!.textContent!;
const settle = async (el: El) => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); await el.updateComplete; };
const fail = async () => { throw new Error("no"); };

describe("every sheet can be dismissed by a button", () => {
  for (const tag of ["re-speaker-switcher", "re-sleep-sheet", "re-item-menu", "re-player-menu"]) {
    it(tag, async () => {
      const el = await make(tag, {});
      const closed = vi.fn();
      el.addEventListener("close", closed);
      q(el, ".head [data-close]")!.click();
      expect(closed).toHaveBeenCalledOnce();
    });
  }

  it("asks to delete with one Cancel, not two", async () => {
    const el = await make("re-playlist-manage-sheet", { mode: "delete", heading: "Delete playlist?", message: "Sure?" });
    const cancels = [...el.shadowRoot!.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Cancel");
    expect(cancels).toHaveLength(1);
  });
});

describe("loading, error and empty states", () => {
  const cases = [
    { tag: "re-services", method: "musicServices", empty: "No music services" },
    { tag: "re-accounts", method: "providers", empty: "No music services" },
    { tag: "re-automations", method: "automations", empty: "No automations yet" },
  ];
  for (const { tag, method, empty } of cases) {
    it(`${tag} says Loading, not empty, until the answer comes`, async () => {
      const el = await make(tag, { api: { [method]: () => new Promise(() => {}), settings: async () => ({}) } });
      expect(text(el)).toContain("Loading…");
      expect(text(el)).not.toContain(empty);
    });

    it(`${tag} says when it can't load, and retries`, async () => {
      let ok = false;
      const api = { [method]: vi.fn(async () => { if (!ok) throw new Error("no"); return []; }), settings: async () => ({}) };
      const el = await make(tag, { api });
      await settle(el);
      expect(text(el)).toContain("Couldn't load");
      expect(text(el)).not.toContain(empty);
      ok = true;
      q(el, "[data-retry]")!.click(); await settle(el);
      expect(text(el)).toContain(empty);
    });
  }

  it("the playlist sheet says Loading, then offers to try again", async () => {
    let reject!: (e: Error) => void;
    const playlists = vi.fn(() => new Promise<never>((_, r) => { reject = r; }));
    const el = await make("re-playlist-sheet", { api: { playlists }, source: { uri: "x" } });
    expect(text(el)).toContain("Loading…");
    reject(new Error("no")); await settle(el);
    expect(text(el)).toContain("Couldn't load your playlists");
    q(el, "[data-retry]")!.click();
    expect(playlists).toHaveBeenCalledTimes(2);
  });

  it("the party sheet does not stay on Loading when the server can't answer", async () => {
    const el = await make("re-party-sheet", { api: { party: fail, providers: fail, settings: fail } });
    await settle(el);
    expect(text(el)).not.toContain("Loading…");
    expect(q(el, "[data-retry]")).not.toBeNull();
  });
});

describe("toast", () => {
  it("keeps a long message up long enough to read it", async () => {
    vi.useFakeTimers();
    const el = await make("re-toast", { message: "Added to Night Drive. The Playlists section on Home is hidden." });
    vi.advanceTimersByTime(3500); await el.updateComplete;
    expect(q(el, "[data-show]")).not.toBeNull();
    vi.advanceTimersByTime(4000); await el.updateComplete;
    expect(q(el, "[data-show]")).toBeNull();
  });
});
