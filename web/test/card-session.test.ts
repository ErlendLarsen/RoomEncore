import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireSession } from "../src/card/card-session";
import "../src/card/roomencore-panel";
import type { RoomEncorePanel } from "../src/card/roomencore-panel";
import { setArtBuilder, webArtSrc } from "../src/art";
import { fakeHass } from "./ha-fake";

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };
const states = (f: { sent: Array<Record<string, unknown>> }) => f.sent.filter((m) => m.path === "/api/v1/state");

afterEach(() => { document.body.innerHTML = ""; setArtBuilder(webArtSrc); vi.restoreAllMocks(); });

describe("acquireSession", () => {
  it("two acquires share one subscribe and one GET /state", async () => {
    const f = fakeHass();
    const a = acquireSession(f.hass);
    const b = acquireSession(f.hass);
    await a.artReady; await settle();
    expect(b).toBe(a);
    expect(f.subs).toHaveLength(1);
    expect(states(f)).toHaveLength(1);
    expect(f.sent.filter((m) => m.type === "roomencore/info")).toHaveLength(1);
    a.release(); b.release();
  });

  it("last release unsubscribes", async () => {
    const f = fakeHass();
    const a = acquireSession(f.hass);
    const b = acquireSession(f.hass);
    await a.artReady; await settle();
    a.release();
    expect(f.unsub).not.toHaveBeenCalled();
    b.release();
    expect(f.unsub).toHaveBeenCalledTimes(1);
  });

  it("sessions keyed by entry id", async () => {
    const f = fakeHass();
    const e1 = acquireSession(f.hass, "e1");
    const e2 = acquireSession(f.hass, "e2");
    const u1 = acquireSession(f.hass);
    const u2 = acquireSession(f.hass, undefined);
    await Promise.all([e1.artReady, e2.artReady, u1.artReady]); await settle();
    expect(e1).not.toBe(e2);
    expect(u1).toBe(u2);
    expect(f.subs).toHaveLength(3);
    [e1, e2, u1, u2].forEach((s) => s.release());
  });

  it("new connection gets a new session", () => {
    const a = acquireSession(fakeHass().hass);
    const b = acquireSession(fakeHass().hass);
    expect(b).not.toBe(a);
    a.release(); b.release();
  });

  it("refused then retry after 30 s", async () => {
    const f = fakeHass({ routes: { "GET /api/v1/state": { status: 401, body: { error: "unauthorized" } } } });
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const s = acquireSession(f.hass);
    const changed = vi.fn();
    s.onChange(changed);
    await s.artReady; await settle();
    expect(s.refused).toBe(true);
    expect(changed).toHaveBeenCalled();
    expect(states(f)).toHaveLength(1);

    now.mockReturnValue(1_000_000 + 29_000);
    s.setHass(f.hass); await settle();
    expect(s.refused).toBe(true);
    expect(states(f)).toHaveLength(1);

    now.mockReturnValue(1_000_000 + 31_000);
    s.setHass(f.hass);
    expect(s.refused).toBe(false);
    await settle();
    expect(states(f)).toHaveLength(2);

    expect(s.refused).toBe(true); // the retry was refused too: auth_required came again
    s.release();
  });

  it("release before the art key arrives never starts the store", async () => {
    let resolve!: (v: unknown) => void;
    const f = fakeHass({ info: () => new Promise((r) => { resolve = r; }) });
    const a = acquireSession(f.hass);
    a.release();
    resolve({ art_key: "k", entry_id: "e1" });
    await a.artReady; await settle();
    expect(f.subs).toHaveLength(0);
    expect(states(f)).toHaveLength(0);
    expect(acquireSession(f.hass)).not.toBe(a);
  });

  it("panel removal keeps card stream", async () => {
    const f = fakeHass();
    const panel = document.createElement("roomencore-panel") as RoomEncorePanel;
    panel.setConfig({});
    document.body.append(panel);
    panel.hass = f.hass;
    const direct = acquireSession(f.hass);
    await direct.artReady; await settle();
    panel.remove();
    expect(f.unsub).not.toHaveBeenCalled();
    direct.release();
    expect(f.unsub).toHaveBeenCalledTimes(1);
  });
});
