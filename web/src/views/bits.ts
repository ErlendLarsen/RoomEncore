import { html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { Group, Track } from "@roomencore/client";
import { artSrc } from "../art";
import { icon } from "../icons";

export const isTv = (g: Group | null | undefined) => g?.audio_format?.source === "tv";

/** What the players show. On the TV input: "TV" as the title, the input format as the artist, no art.
 *  A radio stream: the station, with the stream's song under it. A podcast episode: the show under it. */
export const shownTrack = (g: Group | null | undefined, t: Track | null | undefined): Track | null | undefined => {
  if (isTv(g)) return { ...(t ?? {}), title: "TV", artist: g!.audio_format!.input_format, album: null, art_url: null } as Track;
  if (t?.kind === "radio") {
    const song = [t.artist, t.title].filter(Boolean).join(" – ") || null;
    return t.source ? { ...t, title: t.source, artist: song, album: null } : { ...t, title: t.title || "Radio" };
  }
  return t?.kind === "podcast" ? { ...t, artist: t.source ?? t.artist, album: null } : t;
};

/** A station or episode that is the source itself: the queue waits, and there is nothing to skip to. */
export const outsideQueue = (g: Group | null | undefined) =>
  !!g?.track && g.queue_position == null && (!!g.track.kind || g.resume_position != null);

/** No queue behind it (station, episode, TV): skip, shuffle and repeat would do nothing. */
export const noQueue = (g: Group | null | undefined) => isTv(g) || outsideQueue(g);

/** Seconds a progress bar covers; 0 means no bar (a station, the TV input). */
export const barSeconds = (g: Group | null | undefined, t: Track | null | undefined) => (isTv(g) ? 0 : t?.duration_s ?? 0);

/** Stands where the bar was on a station. */
export const liveLabel = (t: Track | null | undefined) => (t?.kind === "radio" ? html`<div class="live" data-live>Live</div>` : nothing);

/** Covers that have loaded once: a new element for one shows it at once instead of fading in again. */
const loaded = new Set<string>();
const failed = new Set<string>();

/** For a player's current cover: the art to leave under the next one while that downloads (undefined: none).
 *  A track without art, or another `scope` (group), starts over. */
export const coverKeeper = () => {
  let scope: string | undefined, cur: string | undefined, under: string | undefined;
  return (url: string | null | undefined, at?: string) => {
    if (at !== scope) { scope = at; cur = under = undefined; }
    if ((url ?? undefined) !== cur) {
      const last = cur && loaded.has(cur) ? cur : cur && failed.has(cur) ? undefined : under;
      under = url && !loaded.has(url) ? last : undefined;
      cur = url ?? undefined;
    }
    return under;
  };
};

/** Art that can't load leaves the glyph, taking the cover under it along. */
const fail = (url: string) => (e: Event) => {
  failed.add(url);
  (e.target as HTMLElement).parentElement?.querySelectorAll("img").forEach((i) => i.remove());
};

export const cover = (track: Track | null | undefined, cls = "", glyph: "music" | "tv" = "music", under?: string) => html`<div class="art ${cls}">
  ${icon(glyph)}${under && track?.art_url && under !== track.art_url ? keyed(under, html`<img src=${artSrc(under)} alt="" data-ready />`) : ""}${track?.art_url ? keyed(track.art_url, html`<img src=${artSrc(track.art_url)} alt="" decoding="async" data-fade
    ?data-ready=${loaded.has(track.art_url)}
    @load=${(e: Event) => { loaded.add(track.art_url!); (e.target as HTMLElement).setAttribute("data-ready", ""); }} @error=${fail(track.art_url)} />`) : ""}
</div>`;

/** Play/pause with both icons stacked, so the swap is a crossfade rather than a jump. */
export const playButton = (g: Group, onClick: () => void, size = 44) => {
  const playing = g.playback === "playing";
  return html`<button class="play" data-play style="width:${size}px;height:${size}px;box-shadow:var(--shadow-play)"
    aria-label=${playing ? "Pause" : "Play"} @click=${(e: Event) => { e.stopPropagation(); onClick(); }}>
    <span ?data-off=${playing}>${icon("play")}</span>
    <span ?data-off=${!playing}>${icon("pause")}</span>
  </button>`;
};

/** The group's format badges as small text chips; nothing when unknown or badge-less. */
export const formatBadges = (g: Group | null | undefined) => {
  const badges = g?.audio_format?.badges ?? [];
  return badges.length ? html`<div class="badges" data-badges role="group" aria-label="Audio format">
    ${badges.map((b) => html`<span class="badge">${b}</span>`)}</div>` : nothing;
};

/** A range input's filled part, as a CSS variable (WebKit has no ::range-progress). */
export const pct = (v: number, max: number) => `--pct:${max > 0 ? (100 * v) / max : 0}%`;
