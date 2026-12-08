import { describe, expect, it } from "vitest";
import { songRef } from "../src/song-ref";

const ref = "spotify:track:spotify:track:abc123";
const apple = "apple:track:123";
const both = ["spotify", "apple"];

describe("songRef", () => {
  it("takes a provider track ref", () => {
    expect(songRef({ ref, kind: "track" }, both)).toBe(ref);
    expect(songRef({ ref: apple, kind: "track" }, both)).toBe(apple);
  });
  it("prefers track_ref (a Sonos favourite or playlist entry)", () => {
    expect(songRef({ ref: "sonos:track:FV:2/3", track_ref: ref }, both)).toBe(ref);
    expect(songRef({ ref: "sonos:track:FV:2/4", track_ref: apple }, both)).toBe(apple);
  });
  it("reads both Sonos Spotify URI forms", () => {
    for (const scheme of ["x-sonos-spotify", "x-sonosprog-spotify"])
      expect(songRef({ uri: `${scheme}:spotify%3Atrack%3Aabc123?sid=9&flags=8232&sn=1` }, both)).toBe(ref);
  });
  it("reads both Sonos Apple Music URI forms, either case of %3a", () => {
    for (const colon of ["%3a", "%3A"])
      for (const uri of [`x-sonos-http:song${colon}123.mp4?sid=204&flags=8232&sn=2`, `x-sonosapi-hls-static:song${colon}123?sid=204&sn=2`, `x-sonosprog-http:song${colon}123.mp4?sid=204&flags=8232&sn=3`])
        expect(songRef({ uri }, both)).toBe(apple);
  });
  it("only answers for a service that has links", () => {
    const uri = "x-sonos-http:song%3a123.mp4?sid=204&sn=2";
    expect(songRef({ uri }, ["spotify"])).toBeNull();
    expect(songRef({ ref: apple }, ["spotify"])).toBeNull();
    expect(songRef({ track_ref: ref }, ["apple"])).toBeNull();
    expect(songRef({ ref }, [])).toBeNull();
  });
  it("is null for everything else", () => {
    for (const uri of [
      "x-sonos-htastream:RINCON_1:spdif", // TV
      "x-sonosapi-stream:s1?sid=254", // radio
      "x-sonos-spotify:spotify%3Atrack%3Aabc123?sid=12&sn=1", // another service id
      "x-sonos-spotify:spotify%3Atrack%3Aabc123?sid=90",
      "x-rincon-cpcontainer:1004206cspotify%3Aalbum%3Aabc?sid=9", // not a track
      "x-sonos-http:song%3a123.mp4?sid=12&sn=2",
      "x-sonos-http:song%3ai.AbC123.mp4?sid=204&sn=2", // library song
      "x-sonos-http:librarytrack%3ai.AbC123.mp4?sid=204&sn=2",
      "x-sonos-http:librarytrack%3a123.mp4?sid=204&sn=2",
    ]) expect(songRef({ uri }, both)).toBeNull();
    for (const r of ["spotify:album:spotify:album:abc", "apple:album:123", "apple:track:i.AbC123", "fake:track:1"])
      expect(songRef({ ref: r }, [...both, "fake"])).toBeNull();
    expect(songRef({}, both)).toBeNull();
  });
});
