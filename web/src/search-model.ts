import type { ApiClient, MusicProvider, SearchGroup } from "@roomencore/client";

const MIN_CHARS = 2;

type SearchApi = Pick<ApiClient, "searchAll"> & Partial<Pick<ApiClient, "providers">>;

/** Search as you type: debounced, one request in flight, and only the newest answer is kept. `provider` narrows the
 *  search to one service ("all" by default, not remembered: decision 123); `services` are the ones to offer. */
export class SearchModel {
  groups: SearchGroup[] = [];
  loading = false;
  failed = false;
  query = "";
  kind: string = "all";
  provider: string = "all";
  /** Connected providers that can search, for the service picker. */
  services: MusicProvider[] = [];
  /** Settles once `services` is loaded (or failed to load). */
  readonly ready: Promise<void>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort: AbortController | null = null;
  private seq = 0;

  constructor(private api: SearchApi, private onChange: () => void, private debounceMs = 250) {
    this.ready = this.loadServices();
  }

  private async loadServices() {
    try {
      const list = (await this.api.providers?.()) ?? [];
      this.services = list.filter((p) => p.status === "connected" && p.capabilities.includes("search"));
      if (this.provider !== "all" && !this.services.some((p) => p.id === this.provider)) this.setProvider("all");
    } catch { this.services = []; }
    this.onChange();
  }

  setQuery(q: string) {
    this.query = q;
    this.clear();
    if (q.trim().length < MIN_CHARS) return this.reset();
    this.loading = true;
    this.timer = setTimeout(() => void this.run(), this.debounceMs);
    this.onChange();
  }

  setKind(kind: string) {
    this.kind = kind;
    this.onChange(); // the chip answers the tap before any request does
    if (this.query.trim().length < MIN_CHARS) return;
    this.clear();
    void this.run();
  }

  setProvider(id: string) {
    this.provider = id;
    this.onChange();
    if (this.query.trim().length < MIN_CHARS) return;
    this.clear();
    void this.run();
  }

  /** Ask again for the services and the current query, e.g. after a service was linked, added or removed. */
  refresh() {
    void this.loadServices();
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
    this.groups = [];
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
      const groups = await this.api.searchAll(this.query.trim(),
        { kinds: this.kind === "all" ? undefined : [this.kind],
          providers: this.provider === "all" ? undefined : [this.provider], limit: 20 }, abort.signal);
      if (seq !== this.seq) return;
      this.groups = groups;
    } catch {
      if (seq !== this.seq) return;
      this.groups = [];
      this.failed = true;
    }
    this.loading = false;
    this.onChange();
  }
}
