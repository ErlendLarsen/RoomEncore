import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";
import { fakeFetch } from "./fakes";

describe("ApiClient", () => {
  it("sets a room volume with the bearer token", async () => {
    const f = fakeFetch();
    await new ApiClient("http://h:8584", "t", f.fn).setRoomVolume("R1", 30);
    expect(f.calls[0]!.url).toBe("http://h:8584/api/v1/rooms/R1/volume");
    expect(f.calls[0]!.init.method).toBe("POST");
    expect(new Headers(f.calls[0]!.init.headers).get("authorization")).toBe("Bearer t");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ volume: 30 });
  });

  it("moves a queue item", async () => {
    const f = fakeFetch();
    await new ApiClient("http://h", "t", f.fn).moveInQueue("G", 5, 0);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G/queue/move");
    expect(JSON.parse(String(f.calls[0]!.init.body))).toEqual({ from_position: 5, to_position: 0 });
  });

  it("reads a queue page", async () => {
    const f = fakeFetch([{ status: 200, body: { items: [], total: 0, queue_version: 3 } }]);
    const page = await new ApiClient("http://h", "t", f.fn).getQueue("G", 100, 50);
    expect(f.calls[0]!.url).toBe("http://h/api/v1/groups/G/queue?offset=100&limit=50");
    expect(page.queue_version).toBe(3);
  });

  it("maps 401 to an unauthorized ApiError", async () => {
    const f = fakeFetch([{ status: 401, body: { error: "unauthorized" } }]);
    await expect(new ApiClient("http://h", "bad", f.fn).getState()).rejects.toMatchObject(
      { status: 401, code: "unauthorized" });
  });

  it("maps 404 to ApiError with the server code", async () => {
    const f = fakeFetch([{ status: 404, body: { error: "not_found" } }]);
    const err = await new ApiClient("http://h", "t", f.fn).play("X").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: "not_found" });
  });
});
