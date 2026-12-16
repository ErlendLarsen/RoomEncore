import type { AutomationMessage } from "./automations";
// Mirrors server/src/roomencore/model.py as serialised by to_jsonable.
export type Playback = "playing" | "paused" | "stopped" | "transitioning";
export type Repeat = "off" | "all" | "one";
export type EnqueueMode = "play_now" | "next" | "end" | "replace";

export interface Track {
  title: string;
  artist: string | null;
  album: string | null;
  art_url: string | null;
  duration_s: number | null;
  uri: string | null;
  service: string | null;
  /** Absent or null: music. */
  kind?: "radio" | "podcast" | null;
  /** The station or show name. */
  source?: string | null;
  /** A podcast episode's release date, ISO 8601. */
  published?: string | null;
}

export interface Speaker {
  id: string;
  name: string;
  model: string;
  ip: string;
  available: boolean;
  volume: number;
  muted: boolean;
  group_id: string;
  bass: number; // -10..10
  treble: number; // -10..10
  loudness: boolean;
  eq_supported: boolean;
  /** -15..15; null (or absent, from an older server) when the speaker has no sub. */
  sub_gain?: number | null;
  /** -15..15; null when the speaker has no surround channels. */
  surround_tv?: number | null;
  surround_music?: number | null;
}

/** A partial EQ change for `POST /speakers/{id}/eq`. */
export interface SpeakerEq {
  bass?: number; treble?: number; loudness?: boolean;
  sub_gain?: number; surround_tv?: number; surround_music?: number;
}

/** What a group is playing, as format badges. Unknown is `null`; nothing is guessed. */
export type FormatBadge = "Dolby Atmos" | "Dolby Digital" | "Multichannel PCM" | "Stereo PCM" | "Lossless" | "Hi-Res";
export interface AudioFormat {
  badges: FormatBadge[];
  source: "tv" | "track";
  codec: string | null;
  bit_depth: number | null;
  sample_rate: number | null;
  /** The soundbar's own text for the TV input; null for tracks. */
  input_format: string | null;
}

export interface Group {
  id: string;
  coordinator_id: string;
  member_ids: string[];
  name: string;
  playback: Playback;
  volume: number;
  muted: boolean;
  track: Track | null;
  position_s: number | null;
  position_at: number | null; // epoch seconds when position_s was read
  queue_position: number | null;
  queue_version: number;
  /** While a station or episode plays outside the queue: the position the queue was on. */
  resume_position?: number | null;
  shuffle: boolean;
  repeat: Repeat;
  crossfade: boolean;
  sleep_timer_s: number | null; // seconds left when it was read
  sleep_timer_at: number | null; // epoch seconds when sleep_timer_s was read
  /** null when the format is unknown; absent from an older server. */
  audio_format?: AudioFormat | null;
}

export interface HouseholdState {
  version: number;
  speakers: Record<string, Speaker>;
  groups: Record<string, Group>;
}

export interface QueueItem { position: number; track: Track }
export interface QueuePage { items: QueueItem[]; total: number; queue_version: number }

export type MediaKind = "track" | "album" | "playlist" | "favorite" | "station";

export interface MediaItem {
  id: string;
  title: string;
  subtitle: string | null;
  art_url: string | null;
  kind: MediaKind;
  service: string;
  uri: string;
  metadata: string | null;
  queueable: boolean;
  /** `/library/favorites` only: the Spotify album behind a favourite. */
  album_ref?: string;
}

/** One tile of `GET /media`. `ref` plays through the music provider; without it, `uri` (and `metadata`) go to the queue. */
export interface MediaListItem {
  title: string;
  subtitle: string | null;
  art_url: string | null;
  kind: string;
  queueable: boolean;
  ref?: string;
  uri?: string;
  metadata?: string | null;
  /** `favorites` and `playlists` only: the Sonos item id and service name. */
  id?: string;
  service?: string;
  /** Instead of `ref` when no provider knows the `uri`; for adding to a Sonos playlist, not for playing. */
  raw_ref?: string;
}

export interface MediaListSection {
  id: string;
  title: string;
  items: MediaListItem[];
  error?: "unavailable";
}

export interface SearchSection {
  service: string;
  items: MediaItem[];
  error?: "relink" | "busy" | "timeout" | "unavailable";
}

export interface MusicService { name: string; kind: "catalogue" | "smapi"; linked: boolean }

/** `bass`, `treble` and `loudness` are null (or absent) to leave the speaker's EQ as it is. */
export interface SceneSpeaker {
  speaker_id: string; volume: number;
  bass?: number | null; treble?: number | null; loudness?: boolean | null;
}
export interface SceneDraft {
  name: string;
  speakers: SceneSpeaker[];
  coordinator_speaker_id: string;
  source: MediaItem | null;
  shuffle: boolean;
  repeat: Repeat;
  /** null (or absent) leaves crossfade as it is. */
  crossfade?: boolean | null;
  /** 1-1439; null (or absent) leaves the sleep timer as it is. */
  sleep_timer_min?: number | null;
}
export interface Scene extends SceneDraft { id: string }

export type ServerMessage =
  | { type: "state"; state: HouseholdState }
  | { type: "queue_changed"; group_id: string; queue_version: number }
  | { type: "scenes_changed" }
  | { type: "party_changed" }
  | MusicEvent
  | AutomationMessage
  | { type: "error"; group_id: string; error: string; detail: string }
  | { type: "pong" };

/** `GET /settings/https`: whether HTTPS works and what address to use. */
export interface HttpsStatus {
  state: "off" | "external" | "error" | "on";
  problem: "cert_missing" | "key_missing" | "cert_unreadable" | "key_mismatch" | "key_encrypted" | null;
  names: string[];
  expires: string | null;
  address: string | null;
  public_url_covered: boolean | null;
  port_mismatch: boolean;
  dns: { name: string; addresses: string[]; points_here: boolean | null } | null;
}

/** Music events the server sends as-is: accounts changed, a playlist edited, or a notice (e.g. `spotify_fallback`). */
export type MusicEvent =
  | { type: "music_accounts_changed" }
  | { type: "playlist_changed"; ref: string }
  | { type: "notice"; code: string };
