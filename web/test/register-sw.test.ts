import { describe, expect, it, vi } from "vitest";
import { registerSW } from "../src/register-sw";

const nav = () => ({ serviceWorker: { register: vi.fn(() => Promise.resolve({})) } });

describe("registerSW", () => {
  it("skips plain http (no secure context, and stale caches would hide updates)", () => {
    const n = nav();
    expect(registerSW({ protocol: "http:" }, n)).toBe(false);
    expect(n.serviceWorker.register).not.toHaveBeenCalled();
  });
  it("registers on https", () => {
    const n = nav();
    expect(registerSW({ protocol: "https:" }, n)).toBe(true);
    expect(n.serviceWorker.register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });
  it("skips browsers without service workers", () => {
    expect(registerSW({ protocol: "https:" }, {})).toBe(false);
  });
});
