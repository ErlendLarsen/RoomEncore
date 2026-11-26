import { ApiError, type HouseholdState } from "@roomencore/client";

export const TOKEN_KEY = "roomencore.token";

type Loc = Pick<Location, "hash" | "pathname" | "search">;

/** `#token=` in the URL wins and is saved; otherwise the saved token. The hash is removed so it isn't shared by accident. */
export function readToken(loc: Loc, storage: Storage, history: Pick<History, "replaceState">): string | null {
  const fromHash = new URLSearchParams(loc.hash.slice(1)).get("token");
  if (fromHash) {
    storage.setItem(TOKEN_KEY, fromHash);
    history.replaceState(null, "", loc.pathname + loc.search);
    return fromHash;
  }
  return storage.getItem(TOKEN_KEY);
}

/** A `#pair=` code from a pairing QR, or null. The hash is removed either way so the code isn't reused or shared. */
export function readPairCode(loc: Loc, history: Pick<History, "replaceState">): string | null {
  const code = new URLSearchParams(loc.hash.slice(1)).get("pair");
  if (!code) return null;
  history.replaceState(null, "", loc.pathname + loc.search);
  return code;
}

/** What to tell the person when a pairing code is refused. */
export function pairError(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return "That code is wrong or has expired. Make a new one on a paired device.";
  if (e instanceof ApiError && e.status === 429) return "Too many tries. Wait a minute and try again.";
  return "Can't reach the RoomEncore server. Check that it's running and on this network.";
}

/** True if the server accepts the token, false on 401. Anything else (server down) is thrown. */
export async function verifyToken(api: { getState(): Promise<HouseholdState> }): Promise<boolean> {
  try {
    await api.getState();
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return false;
    throw e;
  }
}
