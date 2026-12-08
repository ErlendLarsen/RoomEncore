import { describe, expect, it } from "vitest";
import { spotifyTrackRef } from "../src/spotify-ref";

const ref = "spotify:track:spotify:track:abc123";

describe("spotifyTrackRef", () => {
  it("takes a provider track ref", () => expect(spotifyTrackRef({ ref, kind: "track" })).toBe(ref));
  it("prefers track_ref (a Sonos favourite or playlist entry)", () =>
    expect(spotifyTrackRef({ ref: "sonos:track:FV:2/3", track_ref: ref })).toBe(ref));
  it("reads both Sonos Spotify URI forms", () => {
    for (const scheme of ["x-sonos-spotify", "x-sonosprog-spotify"])
      expect(spotifyTrackRef({ uri: `${scheme}:spotify%3atrack%3aabc123?sid=9&flags=8232&sn=1`.replaceAll("%3a", "%3A") })).toBe(ref);
  });
  it("is null for everything else", () => {
    for (const uri of [
      "x-sonos-htastream:RINCON_1:spdif", // TV
      "x-sonos-http:song%3a123.mp4?sid=204&sn=2", // Apple Music
      "x-sonosapi-stream:s1?sid=254", // radio
      "x-sonos-spotify:spotify%3Atrack%3Aabc123?sid=12&sn=1", // another service id
      "x-sonos-spotify:spotify%3Atrack%3Aabc123?sid=90",
      "x-rincon-cpcontainer:1004206cspotify%3Aalbum%3Aabc?sid=9", // not a track
    ]) expect(spotifyTrackRef({ uri })).toBeNull();
    expect(spotifyTrackRef({ ref: "spotify:album:spotify:album:abc", kind: "album" })).toBeNull();
    expect(spotifyTrackRef({})).toBeNull();
  });
});
