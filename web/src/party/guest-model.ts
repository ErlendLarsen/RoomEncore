import { ApiError, type GuestParty, type PartyRequest } from "@roomencore/client";

/** The guest's party session in localStorage: the join code it belongs to and the guest token. */
export const GUEST_KEY = "roomencore.guest";
export interface GuestSession { code: string; token: string }

type Loc = Pick<Location, "hash" | "pathname" | "search">;

/** The join code from `#c=`; the hash is removed so a screenshot or shared tab doesn't carry it. */
export function readCode(loc: Loc, history: Pick<History, "replaceState">): string | null {
  const code = new URLSearchParams(loc.hash.slice(1)).get("c");
  if (code) history.replaceState(null, "", loc.pathname + loc.search);
  return code || null;
}

/** The saved session when it is for `code`, or any saved session when the page was reopened without a code. */
export function loadGuest(storage: Storage, code: string | null): GuestSession | null {
  try {
    const s = JSON.parse(storage.getItem(GUEST_KEY) ?? "null") as GuestSession | null;
    if (!s || typeof s.token !== "string" || typeof s.code !== "string") return null;
    return code === null || s.code === code ? s : null;
  } catch { return null; }
}
export const saveGuest = (storage: Storage, s: GuestSession) => storage.setItem(GUEST_KEY, JSON.stringify(s));
export const forgetGuest = (storage: Storage) => storage.removeItem(GUEST_KEY);

export const ENDED = "This party has ended";

/** Copy for a failed guest call. `party` fills in the limits when known. */
export function errorCopy(e: unknown, party?: GuestParty | null): string {
  if (!(e instanceof ApiError)) return "Can't reach the party. Check your Wi-Fi.";
  const l = party?.limits;
  switch (e.code) {
    case "not_found": case "unauthorized": return ENDED;
    case "limit_waiting": return `You have ${l?.max_waiting ?? "the most"} songs waiting. Add more once one plays.`;
    case "limit_total": return `You have reached the limit of ${l?.max_total ?? "your"} songs for this party.`;
    case "blocked": return "The host has stopped your requests.";
    case "rate_limited": return "Too many tries. Wait a minute and try again.";
    case "invalid_request": return "Check what you typed and try again.";
    default: return "Something went wrong. Try again.";
  }
}

/** "2 of 3 waiting", plus "· 4 of 10 in all" when the party has a total limit. */
export function limitText(p: GuestParty): string {
  const total = p.limits.max_total === null ? "" : ` · ${p.total} of ${p.limits.max_total} in all`;
  return `${p.waiting} of ${p.limits.max_waiting} waiting${total}`;
}

/** The chip for one of my songs. The server says how many of my songs still wait (`waiting` = pending + queued still
 *  upcoming), so the oldest queued songs beyond that have played. */
export function songStatus(r: PartyRequest, p: GuestParty): string {
  if (r.status === "pending") return "Waiting for approval";
  if (r.status === "rejected") return "Declined";
  if (r.status === "removed") return "Removed";
  const queued = p.mine.filter((m) => m.status === "queued").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const pending = p.mine.filter((m) => m.status === "pending").length;
  const played = Math.max(0, queued.length - Math.max(0, p.waiting - pending));
  return queued.findIndex((m) => m.id === r.id) < played ? "Played" : "In the queue";
}
