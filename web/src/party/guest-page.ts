import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ApiError, GuestApi, type GuestParty, type GuestTrack } from "@roomencore/client";
import { shared } from "../shared";
import { icon } from "../icons";
import "../views/more-sentinel";
import { guestStyles } from "./guest-styles";
import { ENDED, errorCopy, forgetGuest, limitText, loadGuest, readCode, saveGuest, songStatus } from "./guest-model";

/** The page a party guest opens from the QR code (`/party#c=…`). No household token: it joins with a name, keeps the
 *  guest token in localStorage, and polls the party every few seconds while it is visible. */
@customElement("re-guest-party")
export class GuestPage extends LitElement {
  static styles = [shared, guestStyles];

  /** Test seams; the app uses this origin and the real fetch. */
  baseUrl = location.origin;
  fetchFn: typeof fetch = (...a) => fetch(...a);
  debounceMs = 300;
  pollMs = 5000;

  @state() private phase: "join" | "party" | "ended" | "nocode" = "nocode";
  @state() private party: GuestParty | null = null;
  @state() private results: GuestTrack[] = [];
  /** The cursor for the next page of results, and whether it is loading or failed. */
  @state() private next: string | null = null;
  @state() private moreBusy = false;
  @state() private moreFailed = false;
  private query = "";
  @state() private error = "";
  @state() private busy = false;
  @state() private added = new Set<string>();
  private code: string | null = null;
  private api: GuestApi | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private searching: AbortController | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.code = readCode(location, history) ?? this.code;
    const saved = loadGuest(localStorage, this.code);
    if (saved) this.begin(saved.token);
    else this.phase = this.code ? "join" : "nocode";
    document.addEventListener("visibilitychange", this.onVisible);
    window.addEventListener("hashchange", this.onHash);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.onVisible);
    window.removeEventListener("hashchange", this.onHash);
    this.stopPoll();
    if (this.debounce) clearTimeout(this.debounce);
    this.searching?.abort();
  }

  /** Start (or restart) polling at `pollMs`; it pauses while the page is hidden. */
  restartPoll() {
    this.stopPoll();
    this.timer = setInterval(() => { if (document.visibilityState !== "hidden") void this.refresh(); }, this.pollMs);
  }

  /** A new QR scanned while the page is open: drop the old session and start over for that code. */
  private onHash = () => {
    const code = readCode(location, history);
    if (!code || code === this.code) return;
    this.stopPoll();
    this.searching?.abort();
    this.api = null;
    this.code = code;
    this.party = null; this.results = []; this.error = ""; this.added = new Set();
    const saved = loadGuest(localStorage, code);
    if (saved) this.begin(saved.token);
    else this.phase = "join";
  };

  private stopPoll() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  private onVisible = () => { if (document.visibilityState === "visible" && this.api) void this.refresh(); };

  private begin(token: string) {
    this.api = new GuestApi(this.baseUrl, token, this.fetchFn);
    this.phase = "party";
    void this.refresh();
    this.restartPoll();
  }

  private async refresh() {
    const api = this.api;
    if (!api) return;
    try {
      const party = await api.party();
      if (api !== this.api) return; // the session changed while this was in flight
      this.party = party;
      if (this.error === errorCopy(new ApiError(403, "blocked"))) this.error = "";
    } catch (e) { if (api === this.api) this.fail(e); }
  }

  /** 401 (unknown token or the party ended) drops the saved token; other errors show their copy. */
  private fail(e: unknown) {
    if (e instanceof ApiError && (e.status === 401 || (e.code === "not_found" && this.phase === "join"))) {
      forgetGuest(localStorage);
      this.api = null;
      this.stopPoll();
      this.phase = "ended";
      return;
    }
    this.error = errorCopy(e, this.party);
  }

  private async join(e: Event) {
    e.preventDefault();
    const name = (this.renderRoot.querySelector("input[name=name]") as HTMLInputElement).value.trim();
    if (!name || !this.code || this.busy) return;
    this.busy = true;
    this.error = "";
    try {
      const r = await GuestApi.join(this.baseUrl, this.code, name, this.fetchFn);
      saveGuest(localStorage, { code: this.code, token: r.token });
      this.begin(r.token);
    } catch (err) { this.fail(err); } finally { this.busy = false; }
  }

  private onInput(e: Event) {
    const q = (e.target as HTMLInputElement).value.trim();
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.search(q), this.debounceMs);
  }

  private async search(q: string) {
    this.searching?.abort();
    this.query = q; this.next = null; this.moreBusy = false; this.moreFailed = false;
    if (!q || !this.api) { this.results = []; return; }
    const ctl = this.searching = new AbortController();
    try {
      const page = await this.api.searchPage(q, 20, ctl.signal);
      this.results = page.items; this.next = page.next ?? null;
    } catch (e) {
      if (!ctl.signal.aborted) this.fail(e);
    }
  }

  /** The next page of the same search, appended below what is shown. */
  private async more() {
    const cursor = this.next, q = this.query, api = this.api;
    if (!cursor || !api || this.moreBusy) return;
    this.moreBusy = true; this.moreFailed = false;
    const ctl = this.searching = new AbortController();
    try {
      const page = await api.searchPage(q, 20, ctl.signal, cursor);
      if (q === this.query) { this.results = [...this.results, ...page.items]; this.next = page.next ?? null; }
    } catch (e) {
      if (ctl.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) this.fail(e); else this.moreFailed = true;
    } finally { this.moreBusy = false; }
  }

  private async add(t: GuestTrack) {
    if (!this.api || this.busy) return;
    this.busy = true;
    this.error = "";
    try {
      await this.api.request(t.ref);
      this.added = new Set(this.added).add(t.ref);
      await this.refresh();
    } catch (e) { this.fail(e); } finally { this.busy = false; }
  }

  render() {
    return html`<main>${this.body()}</main>`;
  }

  private body() {
    if (this.phase === "nocode") {
      return html`<section class="glass"><h1>Party</h1>
        <p class="muted">Scan the QR code the host shows you, or open the link they sent.</p></section>`;
    }
    if (this.phase === "ended") {
      return html`<section class="glass"><h1>${ENDED}</h1>
        <p class="muted">Thanks for the songs. Ask the host for a new link to join again.</p></section>`;
    }
    if (this.phase === "join") {
      return html`<form class="glass join" @submit=${this.join}>
        <h1>Join the party</h1>
        <p class="muted">Add songs to the music that is playing. Your name shows next to your songs.</p>
        <label for="n">Your name</label>
        <input id="n" name="name" maxlength="30" autocomplete="nickname" required aria-describedby="err" />
        <div id="err" class="err" role="alert">${this.error}</div>
        <button class="go" ?disabled=${this.busy}>${this.busy ? "Joining…" : "Join"}</button>
      </form>`;
    }
    const p = this.party;
    return html`
      <section class="glass">
        <h1>${p?.speaker || "Party"}</h1>
        ${p?.now_playing ? html`<div class="now">${this.art(p.now_playing.art)}
          <div class="meta"><span class="sub">Now playing</span><span class="title">${p.now_playing.title}</span>
          ${p.now_playing.artist ? html`<span class="sub">${p.now_playing.artist}</span>` : nothing}</div></div>`
          : html`<p class="muted">Nothing is playing yet.</p>`}
      </section>
      <section class="glass">
        <label for="q">Find a song</label>
        <input id="q" type="search" placeholder="Song or artist" autocomplete="off" enterkeyhint="search" @input=${this.onInput} />
        <div class="err" role="alert">${this.error}</div>
        ${this.results.length ? html`<ul>${this.results.map((t) => html`<li>${this.art(t.art, true)}
          <div class="meta"><span class="title">${t.title}</span>${t.artist ? html`<span class="sub">${t.artist}</span>` : nothing}</div>
          <button class="add" aria-label="Add ${t.title}" ?disabled=${this.busy} @click=${() => this.add(t)}>
            ${this.added.has(t.ref) ? html`${icon("check")} Added` : html`${icon("plus")} Add`}</button></li>`)}</ul>` : nothing}
        ${this.results.length && this.next ? html`<re-more .busy=${this.moreBusy} .failed=${this.moreFailed} @more=${() => void this.more()}></re-more>` : nothing}
        ${p ? html`<p class="limit muted mono">${limitText(p)}</p>` : nothing}
      </section>
      ${p?.mine.length ? html`<section class="glass"><h2>Your songs</h2><ul>${[...p.mine].reverse().map((r) => html`<li>
        ${this.art(r.art, true)}<div class="meta"><span class="title">${r.title}</span>
        ${r.artist ? html`<span class="sub">${r.artist}</span>` : nothing}</div>
        <span class="chip" data-s=${r.status}>${songStatus(r, p)}</span></li>`)}</ul>
        ${p.approval ? html`<p class="note">The host approves each song before it joins the queue.</p>` : nothing}</section>` : nothing}`;
  }

  /** Cover art; http art can't load on an https page without the household token, so it shows the music icon instead. */
  private art(url: string | null, small = false) {
    const ok = url && !(url.startsWith("http:") && location.protocol === "https:");
    return html`<div class="art ${small ? "sm" : ""}">${ok ? html`<img src=${url} alt="" loading="lazy" />` : icon("music")}</div>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-guest-party": GuestPage } }
