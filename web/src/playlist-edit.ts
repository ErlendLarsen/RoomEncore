import type { MusicItem } from "@roomencore/client";

/** A local edit of a playlist's entries: moves and removals, turned into the ids a save sends. */
export class PlaylistEdit {
  entries: MusicItem[];
  private removedIds: string[] = [];

  constructor(entries: MusicItem[]) { this.entries = [...entries]; }

  move(from: number, to: number) {
    const n = this.entries.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    const [it] = this.entries.splice(from, 1);
    this.entries.splice(to, 0, it!);
  }

  remove(i: number) {
    if (i < 0 || i >= this.entries.length) return;
    const [it] = this.entries.splice(i, 1);
    if (it?.entry_id) this.removedIds.push(it.entry_id);
  }

  result(): { order: string[]; removed: string[] } {
    return { order: this.entries.map((e) => e.entry_id ?? ""), removed: [...this.removedIds] };
  }
}
