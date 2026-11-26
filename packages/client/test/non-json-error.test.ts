import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";

describe("ApiClient non-JSON errors", () => {
  it("turns a plain-text error body into an http_error ApiError", async () => {
    const fn = (async () => new Response("Internal Server Error", { status: 500 })) as typeof fetch;
    const err = await new ApiClient("http://h", "t", fn).getState().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 500, code: "http_error" });
  });
});

describe("ApiClient validation errors", () => {
  it("keeps a 422 detail list out of the message", async () => {
    const body = JSON.stringify({ detail: [{ type: "less_than_equal", loc: ["body", "max_waiting"], msg: "x" }] });
    const fn = (async () => new Response(body, { status: 422 })) as typeof fetch;
    const err = await new ApiClient("http://h", "t", fn).getState().catch((e) => e);
    expect(err).toMatchObject({ status: 422, code: "http_error", message: "422 http_error" });
  });
});
