/** The last few playlists a track was added to, newest first. Per browser; storage that throws is treated as empty. */
const KEY = "roomencore.recentPlaylists";
const MAX = 5;

export function recentPlaylists(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r): r is string => typeof r === "string").slice(0, MAX) : [];
  } catch { return []; }
}

export function forgetPlaylist(ref: string) {
  try { localStorage.setItem(KEY, JSON.stringify(recentPlaylists().filter((r) => r !== ref))); }
  catch { /* storage off: nothing to forget */ }
}

export function rememberPlaylist(ref: string) {
  try { localStorage.setItem(KEY, JSON.stringify([ref, ...recentPlaylists().filter((r) => r !== ref)].slice(0, MAX))); }
  catch { /* storage off: nothing to remember */ }
}
