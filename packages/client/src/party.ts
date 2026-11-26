import { jsonRequest } from "./api";

/** Party mode (M6): the host runs a party in one room; guests join from a link and request songs. */
export type PartyRequestStatus = "pending" | "queued" | "rejected" | "removed";

export interface PartySettings {
  group_id: string;
  service: string;
  /** Default true: requests wait for the host. */
  approval?: boolean;
  /** 1–20 waiting requests per guest; default 3. */
  max_waiting?: number;
  /** 1–200 requests per guest in all; null is no limit. */
  max_total?: number | null;
}
export interface Party extends Required<PartySettings> { code: string; started_at: string }
export interface PartyGuest { id: string; name: string; blocked: boolean; joined_at: string }
export interface PartyRequest {
  id: string; guest_id: string; ref: string; title: string; artist: string | null; art: string | null; uri: string;
  status: PartyRequestStatus; created_at: string;
}
/** GET /party: `join_url` is what the QR code encodes. */
export type HostParty =
  | { active: false }
  | ({ active: true; join_path: string; join_url: string; guests: PartyGuest[]; requests: PartyRequest[] } & Party);

export interface GuestTrack { ref: string; title: string; artist: string | null; album: string | null; art: string | null }
export interface GuestParty {
  room: string; service: string; approval: boolean;
  limits: { max_waiting: number; max_total: number | null };
  now_playing: { title: string; artist: string | null; art: string | null } | null;
  mine: PartyRequest[];
  waiting: number;
  total: number;
}
export interface JoinResult { token: string; guest: { id: string; name: string } }

const enc = encodeURIComponent;

/** The guest side: no household token, only the guest token from `join`. 401 means the party ended. */
export class GuestApi {
  constructor(private baseUrl: string, private token: string,
              private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  static join(baseUrl: string, code: string, name: string,
              fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<JoinResult> {
    return jsonRequest<JoinResult>(fetchFn, `${baseUrl}/api/v1/party/join`, "POST", null, { code, name });
  }

  private req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    return jsonRequest<T>(this.fetchFn, `${this.baseUrl}/api/v1/guest${path}`, method, this.token, body, signal);
  }

  party() { return this.req<GuestParty>("GET", "/party"); }
  async search(q: string, limit = 20, signal?: AbortSignal): Promise<GuestTrack[]> {
    return (await this.req<{ items: GuestTrack[] }>("GET", `/search?q=${enc(q)}&limit=${limit}`, undefined, signal)).items;
  }
  request(ref: string) { return this.req<PartyRequest>("POST", "/requests", { ref }); }
}
