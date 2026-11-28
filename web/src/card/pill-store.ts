/** What each named pill points at, shared by the cards on the page. A pick is remembered in this browser;
 *  the pill card's own starting speaker is only kept while the page lives. */
const picks = new Map<string, string>();
const starts = new Map<string, string>();
const listeners = new Map<string, Set<() => void>>();
const key = (name: string) => `roomencore.pill.${name}`;
const tell = (name: string) => listeners.get(name)?.forEach((f) => f());

function remembered(name: string): string | null {
  try { return localStorage.getItem(key(name)); } catch { return null; } // storage blocked: this page only
}

/** Speaker ids to try, best first: the pick, then where the pill card starts. */
export const pillSpeakers = (name: string) => [picks.get(name) ?? remembered(name), starts.get(name)];

export function pickPill(name: string, speakerId: string) {
  picks.set(name, speakerId);
  try { localStorage.setItem(key(name), speakerId); } catch { /* this page only */ }
  tell(name);
}

export function startPill(name: string, speakerId: string) {
  if (starts.get(name) === speakerId) return; // also stops the pill card hearing itself for ever
  starts.set(name, speakerId);
  tell(name);
}

export function watchPill(name: string, f: () => void): () => void {
  const set = listeners.get(name) ?? new Set();
  listeners.set(name, set.add(f));
  return () => { set.delete(f); };
}
