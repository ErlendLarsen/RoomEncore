import { describe, expect, it } from "vitest";
import { ApiError, type GuestParty, type PartyRequest } from "@roomencore/client";
import { GUEST_KEY, errorCopy, forgetGuest, limitText, loadGuest, readCode, saveGuest, songStatus } from "../src/party/guest-model";

// As the server sends it: integer ids, Unix-time numbers.
const req = (id: number, status: PartyRequest["status"], created_at = 1790000000 + id): PartyRequest =>
  ({ id, guest_id: 1, ref: `r${id}`, title: `T${id}`, artist: null, art: null, uri: `u${id}`, status, created_at });
const party = (p: Partial<GuestParty> = {}): GuestParty => ({
  speaker: "Kitchen", service: "spotify", approval: true, limits: { max_waiting: 3, max_total: null },
  now_playing: null, mine: [], waiting: 0, total: 0, ...p });

describe("errorCopy", () => {
  it.each([
    ["not_found", 404, "This party has ended"],
    ["limit_waiting", 422, "You have 3 songs waiting. Add more once one plays."],
    ["limit_total", 422, "You have reached the limit of 10 songs for this party."],
    ["blocked", 403, "The host has stopped your requests."],
    ["rate_limited", 429, "Too many tries. Wait a minute and try again."],
    ["unauthorized", 401, "This party has ended"],
  ])("%s", (code, status, text) => {
    expect(errorCopy(new ApiError(status, code), party({ limits: { max_waiting: 3, max_total: 10 } }))).toBe(text);
  });

  it("falls back for unknown errors and network failures", () => {
    expect(errorCopy(new ApiError(500, "http_error"))).toBe("Something went wrong. Try again.");
    expect(errorCopy(new TypeError("Failed to fetch"))).toBe("Can't reach the party. Check your Wi-Fi.");
  });

  it("explains a bad name", () => {
    expect(errorCopy(new ApiError(400, "invalid_request"))).toBe("Check what you typed and try again.");
  });
});

describe("limitText", () => {
  it("counts waiting songs and the total when set", () => {
    expect(limitText(party({ waiting: 2 }))).toBe("2 of 3 waiting");
    expect(limitText(party({ waiting: 1, total: 4, limits: { max_waiting: 3, max_total: 10 } })))
      .toBe("1 of 3 waiting · 4 of 10 in all");
  });
});

describe("songStatus", () => {
  it("labels each status", () => {
    const mine = [req(1, "pending"), req(2, "queued"), req(3, "rejected"), req(4, "removed")];
    expect(mine.map((r) => songStatus(r, party({ mine, waiting: 2 })))).toEqual(
      ["Waiting for approval", "In the queue", "Declined", "Removed"]);
  });

  it("marks the oldest queued songs played when fewer are still upcoming", () => {
    const mine = [req(1, "queued"), req(2, "queued"), req(3, "pending")];
    const p = party({ mine, waiting: 2 }); // 1 pending + 1 queued upcoming: the older queued one played
    expect(mine.map((r) => songStatus(r, p))).toEqual(["Played", "In the queue", "Waiting for approval"]);
  });
});

describe("guest storage and code", () => {
  it("reads the code from the hash and strips it", () => {
    const replaced: string[] = [];
    const code = readCode({ hash: "#c=abc", pathname: "/party", search: "" }, { replaceState: (_a, _b, u) => replaced.push(String(u)) });
    expect(code).toBe("abc");
    expect(replaced).toEqual(["/party"]);
    expect(readCode({ hash: "", pathname: "/party", search: "" }, { replaceState: () => {} })).toBeNull();
  });

  it("reuses a saved token only for the same code", () => {
    localStorage.clear();
    saveGuest(localStorage, { code: "abc", token: "t" });
    expect(JSON.parse(localStorage.getItem(GUEST_KEY)!)).toEqual({ code: "abc", token: "t" });
    expect(loadGuest(localStorage, "abc")).toEqual({ code: "abc", token: "t" });
    expect(loadGuest(localStorage, "other")).toBeNull();
    expect(loadGuest(localStorage, null)).toEqual({ code: "abc", token: "t" }); // reopened without the hash
    forgetGuest(localStorage);
    expect(loadGuest(localStorage, "abc")).toBeNull();
  });

  it("ignores junk in storage", () => {
    localStorage.setItem(GUEST_KEY, "{nope");
    expect(loadGuest(localStorage, "abc")).toBeNull();
  });
});
