import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";
import { GuestApi } from "../src/party";
import { fakeFetch } from "./fakes";

const body = (f: ReturnType<typeof fakeFetch>, i = 0) => JSON.parse(String(f.calls[i]!.init.body));
const auth = (f: ReturnType<typeof fakeFetch>, i = 0) => new Headers(f.calls[i]!.init.headers).get("authorization");

describe("party host calls", () => {
  it("reads the party and starts one", async () => {
    const f = fakeFetch([{ status: 200, body: { active: false } }, { status: 200, body: { code: "c" } }]);
    const api = new ApiClient("http://h", "t", f.fn);
    expect(await api.party()).toEqual({ active: false });
    await api.startParty({ group_id: "G", service: "spotify", approval: true, max_waiting: 3, max_total: null });
    expect(f.calls[0]!.url).toBe("http://h/api/v1/party");
    expect(f.calls[1]!.init.method).toBe("PUT");
    expect(body(f, 1)).toEqual({ group_id: "G", service: "spotify", approval: true, max_waiting: 3, max_total: null });
  });

  it("ends the party, rotates the code and sets the public url", async () => {
    const f = fakeFetch();
    const api = new ApiClient("http://h", "t", f.fn);
    await api.endParty();
    await api.rotatePartyCode();
    await api.setPublicUrl("https://music.example.com");
    expect(f.calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      "DELETE http://h/api/v1/party", "POST http://h/api/v1/party/code", "PUT http://h/api/v1/settings/public-url"]);
    expect(body(f, 2)).toEqual({ url: "https://music.example.com" });
  });

  it("moderates requests and guests, encoding ids", async () => {
    const f = fakeFetch();
    const api = new ApiClient("http://h", "t", f.fn);
    await api.approveRequest("r/1");
    await api.rejectRequest("r2");
    await api.removeRequest("r3");
    await api.blockGuest("g1", true);
    expect(f.calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      "POST http://h/api/v1/party/requests/r%2F1/approve", "POST http://h/api/v1/party/requests/r2/reject",
      "DELETE http://h/api/v1/party/requests/r3", "PUT http://h/api/v1/party/guests/g1"]);
    expect(body(f, 3)).toEqual({ blocked: true });
  });
});

describe("GuestApi", () => {
  it("joins without a token and returns the guest token", async () => {
    const f = fakeFetch([{ status: 200, body: { token: "gt", guest: { id: "g", name: "Ada" } } }]);
    const r = await GuestApi.join("http://h", "code1", "Ada", f.fn);
    expect(r.token).toBe("gt");
    expect(f.calls[0]!.url).toBe("http://h/api/v1/party/join");
    expect(auth(f)).toBeNull();
    expect(body(f)).toEqual({ code: "code1", name: "Ada" });
  });

  it("maps a wrong code to ApiError not_found", async () => {
    const f = fakeFetch([{ status: 404, body: { error: "not_found", detail: "no party" } }]);
    const e = await GuestApi.join("http://h", "x", "Ada", f.fn).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe("not_found");
  });

  it("reads the party, searches and requests with the guest token", async () => {
    const f = fakeFetch([
      { status: 200, body: { room: "Kitchen" } },
      { status: 200, body: { items: [{ ref: "r1", title: "T" }] } },
      { status: 201, body: { id: "q1", status: "pending" } },
    ]);
    const g = new GuestApi("http://h", "gt", f.fn);
    expect((await g.party()).room).toBe("Kitchen");
    expect(await g.search("a b")).toEqual([{ ref: "r1", title: "T" }]);
    expect((await g.request("r1")).status).toBe("pending");
    expect(f.calls.map((c) => `${c.init.method ?? "GET"} ${c.url}`)).toEqual([
      "GET http://h/api/v1/guest/party", "GET http://h/api/v1/guest/search?q=a%20b&limit=20",
      "POST http://h/api/v1/guest/requests"]);
    expect(auth(f, 1)).toBe("Bearer gt");
    expect(body(f, 2)).toEqual({ ref: "r1" });
  });

  it("surfaces limit errors by code", async () => {
    const f = fakeFetch([{ status: 422, body: { error: "limit_waiting", detail: "3 waiting" } }]);
    const e = await new GuestApi("http://h", "gt", f.fn).request("r").catch((x) => x);
    expect([e.status, e.code]).toEqual([422, "limit_waiting"]);
  });
});
