import type { ApiClient, QueueItem, Track } from "@roomencore/client";

const PAGE = 100;

/** Where Play Next must move an item so it lands right after the current one (`to` is the final position). */
export const playNextTarget = (from: number, current: number) => (from > current ? current + 1 : current);

/** Wall-clock start of each item after the current one, chained by duration; an unknown duration ends the chain. */
export function startTimes(items: QueueItem[], currentPos: number, progressS: number, nowMs: number): Map<number, Date> {
  const out = new Map<number, Date>();
  const byPos = new Map(items.map((i) => [i.position, i]));
  const cur = byPos.get(currentPos)?.track.duration_s;
  if (cur == null) return out;
  let at = nowMs + (cur - progressS) * 1000;
  for (let p = currentPos + 1; byPos.has(p); p++) {
    out.set(p, new Date(at));
    const d = byPos.get(p)!.track.duration_s;
    if (d == null) break;
    at += d * 1000;
  }
  return out;
}

/** One group's Sonos queue, fetched a page at a time on demand; reloaded when the server says it changed. */
export class QueueModel {
  total = 0;
  private tracks: Array<Track | undefined> = [];
  private pages = new Set<number>();
  private gen = 0;
  private version: number | null = null;
  private target: number | null = null;

  constructor(private api: Pick<ApiClient, "getQueue">, readonly groupId: string, private onChange: () => void) {}

  item(pos: number): QueueItem | undefined {
    const track = this.tracks[pos];
    return track && { position: pos, track };
  }

  /** Make sure every page touching [from, to) is loaded or loading. */
  ensure(from: number, to: number) {
    for (let p = Math.floor(from / PAGE); p <= Math.floor(Math.max(from, to - 1) / PAGE); p++) void this.load(p);
  }

  onQueueChanged(groupId: string, version: number) {
    if (groupId === this.groupId) this.sync(version);
  }

  /** Reload when the server's queue_version differs from ours (catches events missed while asleep). */
  sync(version: number | null | undefined) {
    if (version == null || this.version === null || version === this.version || version === this.target) return;
    this.target = version;
    this.reload();
  }

  reload() {
    this.gen++; // answers to older requests are dropped
    const had = [...this.pages];
    this.pages.clear();
    had.forEach((p) => void this.load(p));
  }

  /** Optimistic edits; the reload after the server answers puts the truth back. */
  remove(pos: number) {
    this.tracks.splice(pos, 1);
    this.total = Math.max(0, this.total - 1);
    this.onChange();
  }
  move(from: number, to: number) {
    const [t] = this.tracks.splice(from, 1);
    this.tracks.splice(to, 0, t);
    this.onChange();
  }

  private async load(p: number) {
    if (this.pages.has(p)) return;
    this.pages.add(p);
    const gen = this.gen;
    try {
      const page = await this.api.getQueue(this.groupId, p * PAGE, PAGE);
      if (gen !== this.gen) return;
      if (p === 0 || page.total !== this.total) this.tracks.length = page.total;
      page.items.forEach((i) => { this.tracks[i.position] = i.track; });
      this.total = page.total;
      this.version = page.queue_version;
      this.onChange();
    } catch {
      if (gen === this.gen) this.pages.delete(p); // retry on the next scroll
    }
  }
}
