import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api";
import { spotifyFinish } from "../src/spotify-finish";
import { fakeFetch } from "./fakes";

describe("spotifyFinish", () => {
  it("posts the address without a token", async () => {
    const f = fakeFetch([{ status: 200, body: { step: "done" } }]);
    await spotifyFinish("http://h", "http://h/spotify-callback?code=c&state=s", f.fn);
    expect(`${f.calls[0]!.init.method} ${f.calls[0]!.url}`).toBe("POST http://h/api/v1/music/spotify/finish");
    expect(new Headers(f.calls[0]!.init.headers).get("authorization")).toBeNull();
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ redirect_url: "http://h/spotify-callback?code=c&state=s" });
  });

  it("throws on a refusal", async () => {
    const f = fakeFetch([{ status: 400, body: { error: "bad_request", detail: "x" } }]);
    expect(await spotifyFinish("http://h", "u", f.fn).catch((e) => e)).toBeInstanceOf(ApiError);
  });
});
