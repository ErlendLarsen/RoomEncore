import { jsonRequest } from "./api";

/** Party mode (M6): the host runs a party in one speaker; guests join from a link and request songs. */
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
export interface Party extends Required<PartySettings> { code: string; started_at: number }
export interface PartyGuest { id: number; name: string; blocked: boolean; joined_at: number }
export interface PartyRequest {
  id: number; guest_id: number; ref: string; title: string; artist: string | null; art: string | null; uri: string;
  status: PartyRequestStatus; created_at: number;
}
/** GET /party: `join_url` is what the QR code encodes. */
export type HostParty =
  | { active: false }
  | ({ active: true; join_path: string; join_url: string; guests: PartyGuest[]; requests: PartyRequest[] } & Party);

export interface GuestSearchPage { items: GuestTrack[]; next: string | null }
export interface GuestTrack { ref: string; title: string; artist: string | null; album: string | null; art: string | null }
export interface GuestParty {
  speaker: string; service: string; approval: boolean;
  limits: { max_waiting: number; max_total: number | null };
  now_playing: { title: string; artist: string | null; art: string | null } | null;
  mine: PartyRequest[];
  waiting: number;
  total: number;
}
export interface JoinResult { token: string; guest: { id: number; name: string } }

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
    return (await this.searchPage(q, limit, signal)).items;
  }
  /** One page of results; `next` is the cursor for the following page, or null at the end. */
  searchPage(q: string, limit = 20, signal?: AbortSignal, cursor?: string | null): Promise<GuestSearchPage> {
    const more = cursor ? `&cursor=${enc(cursor)}` : "";
    return this.req<GuestSearchPage>("GET", `/search?q=${enc(q)}&limit=${limit}${more}`, undefined, signal);
  }
  request(ref: string) { return this.req<PartyRequest>("POST", "/requests", { ref }); }
}
