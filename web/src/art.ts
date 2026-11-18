let token = "";

/** Set once paired; artwork requests carry it because <img> can't send a bearer header. */
export const setArtToken = (t: string) => { token = t; };

/** Speakers serve art over plain http, which an https page can't load, so go through the server. */
export const artSrc = (url: string, protocol = location.protocol) =>
  url.startsWith("http:") && protocol === "https:"
    ? `/api/v1/art?u=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`
    : url;
