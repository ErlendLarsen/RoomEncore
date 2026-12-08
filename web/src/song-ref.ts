/** What `view-links` carries: a song and which of its pages to open, or "radio" to start its radio. */
export interface ViewLinks { ref: string; to: "album" | "artist" | "radio" }

// The same forms the server reads (a song URI carries the track id); sid 9 is Spotify, 204 Apple Music.
const SPOTIFY = /^x-sonos(?:prog)?-spotify:(spotify%3Atrack%3A[A-Za-z0-9]+)\?(.*)$/i;
const APPLE = /^x-sonos(?:(?:prog)?-http:song%3a(\d+)\.mp4|api-hls-static:song%3a(\d+))\?(.*)$/i;
// Apple library songs (`i.`) have no catalog id, so only digits count.
const REF = /^(?:spotify:track:|apple:track:\d+$)/;

function fromUri(uri: string): string | null {
  const s = SPOTIFY.exec(uri);
  if (s) return s[2]!.split("&").includes("sid=9") ? `spotify:track:${decodeURIComponent(s[1]!)}` : null;
  const a = APPLE.exec(uri);
  return a && a[3]!.split("&").includes("sid=204") ? `apple:track:${a[1] ?? a[2]}` : null;
}

/** The track ref behind a search row, a favourite, a queue row or the playing track, if its service is in `links`
 *  (the providers that can show a song's pages); null for anything else. */
export function songRef(x: { ref?: string; track_ref?: string; kind?: string; uri?: string | null }, links: string[]): string | null {
  const ref = x.track_ref || (x.ref && REF.test(x.ref) ? x.ref : x.uri ? fromUri(x.uri) : null);
  return ref && REF.test(ref) && links.includes(ref.split(":")[0]!) ? ref : null;
}
