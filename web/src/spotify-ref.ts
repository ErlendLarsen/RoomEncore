/** What `view-links` carries: a Spotify song and which of its pages to open, or "radio" to start its radio. */
export interface ViewLinks { ref: string; to: "album" | "artist" | "radio" }

// The same two forms the server reads (a song URI carries the track id); sid 9 is Spotify.
const URI = /^x-sonos(?:prog)?-spotify:(spotify%3Atrack%3A[A-Za-z0-9]+)\?(.*)$/i;

/** The `spotify:track:` ref behind a search row, a favourite, a queue row or the playing track; null for anything else. */
export function spotifyTrackRef(x: { ref?: string; track_ref?: string; kind?: string; uri?: string | null }): string | null {
  if (x.track_ref) return x.track_ref;
  if (x.ref?.startsWith("spotify:track:")) return x.ref;
  const m = x.uri ? URI.exec(x.uri) : null;
  return m && m[2]!.split("&").includes("sid=9") ? `spotify:track:${decodeURIComponent(m[1]!)}` : null;
}
