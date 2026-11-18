import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreEvent } from "@roomencore/client";
import "../src/app-root";
import type { AppRoot } from "../src/app-root";
import { TOKEN_KEY } from "../src/pairing";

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
  it("shows pairing when there is no token", async () => {
    const el = await mount();
    expect(el.shadowRoot!.querySelector("re-pairing")).not.toBeNull();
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
});
