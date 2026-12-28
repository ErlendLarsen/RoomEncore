let token = "";

/** Set once paired; artwork requests carry it because <img> can't send a bearer header. */
export const setArtToken = (t: string) => { token = t; };

/** Turns an art URL from the server into one the page can load. */
export type ArtBuilder = (url: string) => string;

/** Web app: speakers serve art over plain http, which an https page can't load, so go through the server. */
export const webArtSrc = (url: string, protocol = location.protocol) =>
  url.startsWith("http:") && protocol === "https:"
    ? `/api/v1/art?u=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`
    : url;

/** Home Assistant card: speaker art always goes through the integration's art view, unlocked by its art key. */
export const haArtSrc = (key: string): ArtBuilder => (url) =>
  url.startsWith("http:") ? `/api/roomencore/art?u=${encodeURIComponent(url)}&key=${encodeURIComponent(key)}` : url;

let builder: ArtBuilder = (url) => webArtSrc(url);

/** The card swaps the builder; the web app keeps the default. */
export const setArtBuilder = (b: ArtBuilder) => { builder = b; };

// History and Home pins saved before 600px still hold Apple's 300px address.
export const artSrc = (url: string) => builder(url.replace(/(\.mzstatic\.com\/.*\/)300x300(?=[a-z]*\.jpg$)/, "$1600x600"));
