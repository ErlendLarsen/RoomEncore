// Pure helper for the relay page: no storage, no network, no logging.
const fail = (reason) => ({ ok: false, reason });

function privateHost(h) {
  if (h.startsWith("[")) {
    const v = h.slice(1, -1).toLowerCase();
    return v === "::1" || /^f[cd][0-9a-f]{2}:/.test(v) || /^fe[89ab][0-9a-f]:/.test(v);
  }
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".home.arpa") || !h.includes(".")) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

function decodeOrigin(state) {
  try {
    const part = state.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function targetFor(search) {
  const q = new URLSearchParams(search);
  if (q.get("error")) return fail("Spotify did not complete the sign-in. You can close this page and try again.");
  const code = q.get("code");
  const state = q.get("state");
  if (!code || !state) return fail("This page is missing its sign-in details. Start again from RoomEncore.");
  const raw = decodeOrigin(state);
  if (!raw) return fail("The sign-in link is damaged. Start again from RoomEncore.");
  let u;
  try {
    u = new URL(raw);
  } catch {
    return fail("The sign-in link is damaged. Start again from RoomEncore.");
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== raw) {
    return fail("The sign-in link points to an address that is not allowed.");
  }
  if (u.protocol === "http:" && !privateHost(u.hostname)) {
    return fail("RoomEncore must be on your home network or use https.");
  }
  const url = new URL("/spotify-callback", u.origin);
  url.search = "code=" + encodeURIComponent(code) + "&state=" + encodeURIComponent(state);
  return { ok: true, url: url.href };
}
