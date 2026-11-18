import type { EnqueueMode, HouseholdState, QueuePage, Repeat } from "./types";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? `${status} ${code}`);
    this.name = "ApiError";
  }
}

const enc = encodeURIComponent;

/** Typed calls for every /api/v1 route. Positions are 0-based, volumes 0–100. */
export class ApiClient {
  constructor(private baseUrl: string, private token: string,
              private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await this.fetchFn(`${this.baseUrl}/api/v1${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : undefined;
    if (!res.ok) throw new ApiError(res.status, data?.error ?? "http_error", data?.detail);
    return data as T;
  }

  health() { return this.req<{ status: string; version: string }>("GET", "/health"); }
  getState() { return this.req<HouseholdState>("GET", "/state"); }

  play(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/play`); }
  pause(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/pause`); }
  next(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/next`); }
  previous(g: string) { return this.req<void>("POST", `/groups/${enc(g)}/previous`); }
  seek(g: string, position_s: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/seek`, { position_s });
  }
  setGroupVolume(g: string, volume: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/volume`, { volume });
  }
  setPlayMode(g: string, mode: { shuffle?: boolean; repeat?: Repeat }) {
    return this.req<void>("POST", `/groups/${enc(g)}/play-mode`, mode);
  }
  setRoomVolume(r: string, volume: number) {
    return this.req<void>("POST", `/rooms/${enc(r)}/volume`, { volume });
  }
  setRoomMute(r: string, muted: boolean) {
    return this.req<void>("POST", `/rooms/${enc(r)}/mute`, { muted });
  }
  async regroup(coordinator_id: string, member_ids: string[]): Promise<string> {
    const r = await this.req<{ group_id: string }>("PUT", "/groups", { coordinator_id, member_ids });
    return r.group_id;
  }
  ungroup(r: string) { return this.req<void>("POST", `/rooms/${enc(r)}/ungroup`); }

  getQueue(g: string, offset = 0, limit = 100) {
    return this.req<QueuePage>("GET", `/groups/${enc(g)}/queue?offset=${offset}&limit=${limit}`);
  }
  enqueue(g: string, uri: string, mode: EnqueueMode, metadata?: string) {
    return this.req<{ accepted: boolean }>("POST", `/groups/${enc(g)}/queue`, { uri, mode, metadata });
  }
  clearQueue(g: string) { return this.req<void>("DELETE", `/groups/${enc(g)}/queue`); }
  removeFromQueue(g: string, position: number) {
    return this.req<void>("DELETE", `/groups/${enc(g)}/queue/${position}`);
  }
  moveInQueue(g: string, from_position: number, to_position: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/queue/move`, { from_position, to_position });
  }
  playFromQueue(g: string, position: number) {
    return this.req<void>("POST", `/groups/${enc(g)}/queue/${position}/play`);
  }
}
