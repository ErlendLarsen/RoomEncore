import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";
import { claimPairing } from "../src/pairing";
import { fakeFetch } from "./fakes";

describe("pairing", () => {
  it("makes a code with the API token", async () => {
    const code = { code: "042917", expires_at: 1790000300, pair_url: "http://h/#pair=042917" };
    const f = fakeFetch([{ status: 200, body: code }]);
    expect(await new ApiClient("http://h", "t", f.fn).createPairingCode()).toEqual(code);
    expect(`${f.calls[0]!.init.method} ${f.calls[0]!.url}`).toBe("POST http://h/api/v1/pairing");
  });

  it("reads the HTTPS status", async () => {
    const f = fakeFetch([{ status: 200, body: { state: "off" } }]);
    expect(await new ApiClient("http://h", "t", f.fn).httpsStatus()).toEqual({ state: "off" });
    expect(`${f.calls[0]!.init.method} ${f.calls[0]!.url}`).toBe("GET http://h/api/v1/settings/https");
  });

  it("claims a code without a token and returns the API token", async () => {
    const f = fakeFetch([{ status: 200, body: { token: "api" } }]);
    expect(await claimPairing("http://h", "042917", f.fn)).toBe("api");
    expect(f.calls[0]!.url).toBe("http://h/api/v1/pairing/claim");
    expect(new Headers(f.calls[0]!.init.headers).get("authorization")).toBeNull();
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ code: "042917" });
  });

  it("maps a wrong code to ApiError not_found", async () => {
    const f = fakeFetch([{ status: 404, body: { error: "not_found", detail: "no such pairing code" } }]);
    const e = await claimPairing("http://h", "1", f.fn).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe("not_found");
  });
});
