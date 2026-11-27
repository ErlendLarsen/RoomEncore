import { html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { Group, Track } from "@roomencore/client";
import { artSrc } from "../art";
import { icon } from "../icons";

export const isTv = (g: Group | null | undefined) => g?.audio_format?.source === "tv";

/** On the TV input: "TV" as the title, the input format as the artist, no art. */
export const shownTrack = (g: Group | null | undefined, t: Track | null | undefined): Track | null | undefined =>
  isTv(g) ? { ...(t ?? {}), title: "TV", artist: g!.audio_format!.input_format, album: null, art_url: null } as Track : t;

export const cover = (track: Track | null | undefined, cls = "", glyph: "music" | "tv" = "music") => html`<div class="art ${cls}">
  ${icon(glyph)}${track?.art_url ? keyed(track.art_url, html`<img src=${artSrc(track.art_url)} alt="" decoding="async" data-fade
    @load=${(e: Event) => (e.target as HTMLElement).setAttribute("data-ready", "")} @error=${(e: Event) => (e.target as HTMLElement).remove()} />`) : ""}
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
