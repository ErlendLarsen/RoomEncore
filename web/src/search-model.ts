import type { ApiClient, MediaKind, SearchSection } from "@roomencore/client";

const DEBOUNCE_MS = 300;
const MIN_CHARS = 2;

/** Search as you type: debounced, one request in flight, and only the newest answer is kept. */
export class SearchModel {
  sections: SearchSection[] = [];
  loading = false;
  failed = false;
  query = "";
  kind: MediaKind | "all" = "all";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort: AbortController | null = null;
  private seq = 0;

  constructor(private api: Pick<ApiClient, "search">, private onChange: () => void) {}

  setQuery(q: string) {
    this.query = q;
    this.clear();
    if (q.trim().length < MIN_CHARS) return this.reset();
    this.loading = true;
    this.timer = setTimeout(() => void this.run(), DEBOUNCE_MS);
    this.onChange();
  }

  setKind(kind: MediaKind | "all") {
    this.kind = kind;
    this.onChange(); // the chip answers the tap before any request does
    if (this.query.trim().length < MIN_CHARS) return;
    this.clear();
    void this.run();
  }

  /** Ask again for the current query, e.g. after a service was linked. */
  refresh() {
    if (this.query.trim().length < MIN_CHARS) return;
    this.clear();
    void this.run();
  }

  stop() { this.clear(); }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.abort?.abort();
    this.abort = null;
    this.seq++; // whatever was in flight is stale now
  }

  private reset() {
    this.sections = [];
    this.loading = false;
    this.failed = false;
    this.onChange();
  }

  private async run() {
    this.timer = null;
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    const seq = ++this.seq;
    this.loading = true;
    this.failed = false;
    this.onChange();
    try {
      const sections = await this.api.search(this.query.trim(), this.kind === "all" ? undefined : [this.kind], 20, abort.signal);
      if (seq !== this.seq) return;
      this.sections = sections;
    } catch {
      if (seq !== this.seq) return;
      this.sections = [];
      this.failed = true;
    }
    this.loading = false;
    this.onChange();
  }
}
