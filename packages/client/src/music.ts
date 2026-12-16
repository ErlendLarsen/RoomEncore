/** Music provider types (server Item/Page/Search shapes) and a short-lived browse cache. */

export interface MusicItem {
  ref: string;
  kind: string;
  title: string;
  subtitle?: string | null;
  art_url?: string | null;
  duration_s?: number | null;
  /** A podcast episode's summary, from services that send one. */
  description?: string;
  /** A podcast episode's release date, ISO 8601; null when unknown. */
  published?: string | null;
  playable: boolean;
  browsable: boolean;
  editable: boolean;
  provider: string;
  entry_id?: string | null;
  /** The Spotify song behind a Sonos favourite or playlist entry. */
  track_ref?: string;
  /** The Spotify album behind a Sonos favourite: where it opens. */
  album_ref?: string;
}

/** A song's album and artist; null when the service doesn't name one. */
export interface MusicLinks { album: MusicItem | null; artist: MusicItem | null }

export interface ArtistPage { artist: MusicItem; top: MusicItem[]; sections: { title: string; items: MusicItem[] }[] }

/** An item from play history (server Item plus when and where it played). */
export type HistoryItem = MusicItem & { played_at: string; speakers: string[] };
export type SuggestedItem = MusicItem & { score: number };

export interface MusicPage { items: MusicItem[]; next: string | null }

export type SearchStatus = "ok" | "needs_reconnect" | "timeout" | "error";

export interface SearchGroup {
  provider: string;
  name: string;
  status: SearchStatus;
  sections: Record<string, MusicItem[]>;
  next: Record<string, string | null>;
}

export type ProviderState = "connected" | "needs_reconnect" | "not_connected";
export type ProviderCapability =
  | "search" | "library" | "playlist_edit" | "save" | "stations" | "recommendations" | "recent" | "links";

export interface MusicProvider {
  id: string;
  name: string;
  status: ProviderState;
  capabilities: ProviderCapability[];
  library_kinds: string[];
  /** Whether Sonos can play from this account; null when it doesn't apply or is unknown. */
  sonos_account?: boolean | null;
  /** Spotify only: true when the own developer-app sign-in exists. */
  own_app?: boolean;
  /** Only on added services: the id in the Sonos catalogue. */
  service_id?: number;
}

/** A row of `GET /music/catalog`: a Sonos service that can be added. */
export interface CatalogService { id: number; name: string; login: boolean; added: boolean; suggested: boolean }

export type HomeSectionKind = "recent" | "suggestions" | "playlists" | "favourites" | "pins";
/** The Home layout section a shelf belongs to. */
export interface Shelf { title: string; provider: string; section?: HomeSectionKind; items: MusicItem[] }
export interface HomeSection { kind: HomeSectionKind; provider: string }
export interface HomeOption extends HomeSection { provider_name: string; status: string }
/** `GET /settings/home`: shown sections in order; `custom` false means the computed default. */
export interface HomeLayout { sections: HomeSection[]; custom: boolean; options: HomeOption[] }

/** `/settings/home/pins`: `radio` and one list per service, keyed by provider id. */
export interface HomePins { lists: Record<string, MusicItem[]> }

export interface ConnectStep { step: "done" | "open_url" | "paste_url"; url?: string; storefront?: string }

export const CACHE_TTL_MS = 5 * 60_000;

/** Caches browse results for five minutes; failed loads are not kept. */
export class MusicCache {
  private entries = new Map<string, { at: number; value: Promise<unknown> }>();

  constructor(private now: () => number = Date.now) {}

  get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at <= CACHE_TTL_MS) return hit.value as Promise<T>;
    const value = load();
    this.entries.set(key, { at: this.now(), value });
    value.catch(() => { if (this.entries.get(key)?.value === value) this.entries.delete(key); });
    return value;
  }

  invalidate(prefix?: string): void {
    if (prefix === undefined) { this.entries.clear(); return; }
    for (const k of [...this.entries.keys()]) if (k.startsWith(prefix)) this.entries.delete(k);
  }
}
