import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@roomencore/client";
import { TOKEN_KEY, readPairCode, readToken, verifyToken } from "../src/pairing";

function mem(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
}

describe("readToken", () => {
  it("takes #token= from the URL, saves it and clears the hash", () => {
    const storage = mem();
    const replace = vi.fn();
    const token = readToken({ hash: "#token=abc", pathname: "/", search: "" }, storage, { replaceState: replace });
    expect(token).toBe("abc");
    expect(storage.getItem(TOKEN_KEY)).toBe("abc");
    expect(replace).toHaveBeenCalledWith(null, "", "/");
  });

  it("falls back to storage when there is no hash", () => {
    const storage = mem();
    storage.setItem(TOKEN_KEY, "saved");
    expect(readToken({ hash: "", pathname: "/", search: "" }, storage, { replaceState: vi.fn() })).toBe("saved");
  });

  it("returns null with nothing anywhere", () => {
    expect(readToken({ hash: "", pathname: "/", search: "" }, mem(), { replaceState: vi.fn() })).toBeNull();
  });
});

describe("readPairCode", () => {
  it("takes #pair= from the URL and clears the hash", () => {
    const replace = vi.fn();
    expect(readPairCode({ hash: "#pair=042137", pathname: "/", search: "?x=1" }, { replaceState: replace })).toBe("042137");
    expect(replace).toHaveBeenCalledWith(null, "", "/?x=1");
  });

  it("is null and leaves the URL alone without one", () => {
    const replace = vi.fn();
    expect(readPairCode({ hash: "#token=abc", pathname: "/", search: "" }, { replaceState: replace })).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("verifyToken", () => {
  it("is false on 401", async () => {
    const api = { getState: () => Promise.reject(new ApiError(401, "unauthorized")) };
    expect(await verifyToken(api)).toBe(false);
  });

  it("is true when state loads", async () => {
    const api = { getState: () => Promise.resolve({ speakers: [], groups: [] } as never) };
    expect(await verifyToken(api)).toBe(true);
  });

  it("rethrows other errors so the view can say the server is unreachable", async () => {
    const api = { getState: () => Promise.reject(new TypeError("fetch failed")) };
    await expect(verifyToken(api)).rejects.toThrow("fetch failed");
  });
});
