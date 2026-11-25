import { ApiClient, HouseholdStore } from "@roomencore/client";
import { Actions } from "../actions";
import { haArtSrc, setArtBuilder } from "../art";
import { HaSocket, haFetch, type HassLike } from "./ha-transport";

export const RETRY_MS = 30_000;

type StoreLike = Pick<HouseholdStore, "subscribe" | "stop" | "start" | "status" | "state" | "selectedGroupId" | "select">;

/** One connection to RoomEncore shared by every card on a dashboard (per HA connection and entry). */
export interface CardSession {
  store: HouseholdStore;
  api: ApiClient;
  actions: Actions;
  /** Settles once the art key is loaded (or failed) and the store has been started. */
  artReady: Promise<void>;
  /** The server refused the integration's token; cleared when a retry starts. */
  refused: boolean;
  setHass(h: HassLike): void;
  /** Called when `refused` changes. */
  onChange(fn: () => void): () => void;
  release(): void;
}

const sessions = new WeakMap<object, Map<string, CardSession & { count: number }>>();

/** The session for this connection and entry, created on first use; each acquire must be matched by one `release()`. */
export function acquireSession(hass: HassLike, entryId?: string): CardSession {
  const key = entryId ?? "";
  let byEntry = sessions.get(hass.connection);
  if (!byEntry) sessions.set(hass.connection, (byEntry = new Map()));
  let session = byEntry.get(key);
  if (!session) byEntry.set(key, (session = create(hass, entryId, () => byEntry.delete(key))));
  session.count++;
  return session;
}

function create(first: HassLike, entryId: string | undefined, drop: () => void): CardSession & { count: number } {
  let hass = first;
  const getHass = () => hass;
  const listeners = new Set<() => void>();
  const api = new ApiClient("", "ha", haFetch(getHass, entryId));
  const store = new HouseholdStore(api, (onMessage, onStatus) => new HaSocket(getHass, entryId, onMessage, onStatus));
  let refusedAt = 0;
  const notify = () => listeners.forEach((fn) => fn());

  const s: CardSession & { count: number } = {
    count: 0,
    store, api, actions: new Actions(store, api), refused: false,
    artReady: Promise.resolve(),
    setHass(h) {
      hass = h;
      if (s.refused && Date.now() - refusedAt >= RETRY_MS) {
        s.refused = false;
        void store.start();
        notify();
      }
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    release() {
      if (--s.count > 0) return;
      unsubscribe(); store.stop(); drop();
    },
  };
  const unsubscribe = store.subscribe((e) => {
    if (e.type !== "auth_required") return;
    s.refused = true;
    refusedAt = Date.now();
    store.stop();
    notify();
  });

  setArtBuilder((url) => url); // card mode: never the web app's /api/v1/art form, even before the key arrives
  /** The art key comes first: views render art from the first state and won't re-render until their data changes. */
  s.artReady = loadArtKey(first, entryId).then(() => { if (s.count > 0) void store.start(); });
  return s;
}

/** Speaker art goes through HA's art view; the key unlocks it, since <img> can't send HA's bearer header. */
async function loadArtKey(hass: HassLike, entryId?: string) {
  try {
    const info = await hass.callWS<{ art_key: string }>(entryId ? { type: "roomencore/info", entry_id: entryId } : { type: "roomencore/info" });
    setArtBuilder(haArtSrc(info.art_key));
  } catch { /* speaker art won't load; the rest works */ }
}

/** The shared store for one card: its own `stop()` (the app calls it when leaving the DOM) must not stop the stream. */
export function storeView(store: HouseholdStore): StoreLike {
  return {
    subscribe: (fn) => store.subscribe(fn),
    start: () => store.start(),
    stop: () => {},
    get status() { return store.status; },
    get state() { return store.state; },
    get selectedGroupId() { return store.selectedGroupId; },
    select: (id) => store.select(id),
  };
}
