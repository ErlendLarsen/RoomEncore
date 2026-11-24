# Small HA cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four small Lovelace cards (`custom:roomencore-now-playing`, `-queue`, `-search`, `-playlist`) that each show one room's slice of RoomEncore, share one connection per HA connection and entry, and ship in the existing `roomencore-panel.js` bundle.

**Architecture:** A refcounted `card-session.ts` owns the store, api, actions and art key per (`hass.connection`, `entry_id`); the panel and every card acquire it and release it on disconnect. A `RoomEncoreCardBase` custom element handles config, theme, session lifetime, group resolution, the missing-room notice and toasts; each card is a thin subclass that renders existing views (`re-mini-player`, `re-now-playing`, `re-queue`, `re-search`, `re-music-detail`, `re-playlist`) with its own models.

**Tech Stack:** TypeScript, Lit, `@roomencore/client` (`HouseholdStore`, `ApiClient`), HA websocket transport (`ha-transport.ts`), vitest + happy-dom, Vite card build.

**Spec:** `docs/superpowers/specs/2026-11-24-small-cards-design.md`

## Global Constraints

- No server or integration changes. All work is in `web/` plus `docs/integration.md`.
- Card types: `roomencore-now-playing`, `roomencore-queue`, `roomencore-search`, `roomencore-playlist`; all defined from the `roomencore-panel.js` bundle.
- Config: `entity` (must start with `media_player.`), `room`, `entry_id`; queue adds `height` (default 420); playlist adds `playlist`. Unknown keys ignored.
- Card sizes: now playing 2, queue 6, search 6, playlist 5.
- Refused connection: retry no sooner than 30 s (`RETRY_MS = 30_000`).
- Cards never read or change `store.selectedGroupId`.
- Unhandled view events (`link-service`, `playlist-add`, `playing-more`, `group`, `more`) → toast `Open RoomEncore to do that`.
- Copy: `Room not found: <name>`, `Nothing playing in <room>`, sentence case.
- Positions 0-based, volumes 0–100. Name is RoomEncore; "Sonos" only descriptively.
- Commands (in `web/`): `npm test`, `npm run typecheck`, `npm run build:card`.
- TDD: failing test first. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A card and the panel on the same dashboard: removing the panel must not stop the card's stream (panel holds a non-owning store view) — Task 1 test `panel removal keeps card stream`.
2. The same card element moved between views (disconnect then connect) re-acquires a session and does not leak a subscribe — Task 2 test `reconnect re-acquires and releases cleanly`.
3. The registry call fails or the entity isn't a RoomEncore entity: fall back to `states[entity].attributes.friendly_name` matched case-insensitively against group/room names — Task 2 test `entity falls back to friendly name`.
4. The resolved group changes (room joins another group) while the queue card is up: the card rebuilds its `QueueModel` for the new group id instead of showing the old queue — Task 3 test `queue card follows regroup`.
5. Two cards on different `entry_id`s get two sessions; same `entry_id` (or both unset) share one — Task 1 test `sessions keyed by entry id`.

---

### Task 1: Shared HA fake and card session; panel moves onto it

**Files:**
- Create: `web/test/ha-fake.ts` (move `fakeHass` out of `card.test.ts`)
- Create: `web/src/card/card-session.ts`
- Modify: `web/src/card/ha-transport.ts` (`HassLike` optional fields)
- Modify: `web/src/card/roomencore-panel.ts` (use the session; drop its own `start`/`loadArtKey`/retry code)
- Modify: `web/test/card.test.ts` (import `fakeHass` from `./ha-fake`)
- Test: `web/test/card-session.test.ts`

**Interfaces:**
- Produces:
  - `HassLike` gains `entities?: Record<string, { entity_id: string; platform?: string }>` and `states?: Record<string, { attributes: { friendly_name?: string } }>`.
  - `fakeHass(opts?: { admin?; routes?; info?; entities?; states?; registry?: Record<string, { unique_id: string; platform: string }> | "fail" })` → `{ hass, sent, subs, unsub, push }` (same shape as today). `config/entity_registry/get` with `{entity_id}` answers from `registry`, rejects when `"fail"` or missing.
  - `interface CardSession { store: HouseholdStore; api: ApiClient; actions: Actions; artReady: Promise<void>; refused: boolean; setHass(h: HassLike): void; onChange(fn: () => void): () => void; release(): void }`
  - `acquireSession(hass: HassLike, entryId?: string): CardSession` — map is `WeakMap<connection, Map<entry_id ?? "", Entry>>`; same key returns the same session with refcount +1. First acquire creates `ApiClient("", "ha", haFetch(getHass, entryId))`, `HouseholdStore` with `HaSocket`, `Actions(store, api)`, calls `store.start()`, and loads the art key once (`roomencore/info` → `setArtBuilder(haArtSrc(art_key))`, identity builder until then). The session subscribes to its store: on `auth_required` it sets `refused = true`, records the time, stops the store and calls `onChange` listeners. `setHass` updates the hass the transport reads; if refused and ≥ `RETRY_MS` (30 000) have passed, it clears `refused`, starts the store again and notifies. `release()` decrements; at 0 it stops the store and drops the map entry.
  - `storeView(store): StoreLike` (exported from `card-session.ts`) — delegates `subscribe/start/status/state/selectedGroupId/select` to the store; `stop()` does nothing.
- Consumes: existing `ApiClient`, `HouseholdStore`, `Actions`, `HaSocket`, `haFetch`, `setArtBuilder`, `haArtSrc`.

- [ ] **Step 1: Failing tests** in `card-session.test.ts`:
  - `two acquires share one subscribe and one GET /state` — two `acquireSession(hass)` → `subs.length === 1`, one `GET /api/v1/state` in `sent`, one `roomencore/info`; same object returned.
  - `last release unsubscribes` — release both → `unsub` called once; release one only → not called.
  - `sessions keyed by entry id` — `acquireSession(hass,"e1")` and `acquireSession(hass,"e2")` are different objects, two subscribes; `undefined` and `undefined` share.
  - `new connection gets a new session` — a second `fakeHass()` gives a different session.
  - `refused then retry after 30 s` — route `GET /state` → 401: `refused === true`, listener called; `setHass` at +29 s → still refused, no new `GET /state`; at +31 s → `refused === false`, new `GET /state` sent (mock `Date.now` as the panel test does).
  - `panel removal keeps card stream` — create a `roomencore-panel` and a session acquired directly with the same hass; remove the panel → `unsub` not called; release the direct session → `unsub` called.
- [ ] **Step 2:** `cd web && npx vitest run test/card-session.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Move `fakeHass` to `test/ha-fake.ts` with the new options and handler; implement `card-session.ts` as specified. Rewrite the panel's `start()` as `this.session = acquireSession(hass, entry)`, `this.app.attach(storeView(session.store), session.actions, session.api)`, set `this.app.refused` from `session.onChange`; `set hass` calls `session.setHass`; `disconnectedCallback` detaches the app and calls `release()`, `connectedCallback` re-acquires if hass is known. Keep the panel's behaviour (art-key wait, refused text, one `roomencore/info`) identical.
- [ ] **Step 4:** `npm test && npm run typecheck` → all PASS, including every existing test in `card.test.ts` unchanged apart from the import.
- [ ] **Step 5:** Commit `feat(card): shared refcounted card session; panel uses it`.

### Task 2: Card base

**Files:**
- Create: `web/src/card/base-card.ts`
- Create: `web/src/card/resolve-group.ts`
- Test: `web/test/base-card.test.ts`

**Interfaces:**
- Consumes: `acquireSession`, `CardSession`, `fakeHass` (Task 1); `themeCss` and `re-toast`.
- Produces:
  - `interface CardConfig { type?: string; entity?: string; room?: string; entry_id?: string; [k: string]: unknown }`
  - `async function resolveGroup(state: HouseholdState, hass: HassLike, cfg: CardConfig, cache: Map<string, string | null>): Promise<{ group: Group | null; label: string | null }>` in `resolve-group.ts`:
    1. `entity`: `callWS({type:"config/entity_registry/get", entity_id})`; if `platform === "roomencore"`, `unique_id` is the room id (cached per entity, including a failure as `null`); group = `state.groups[state.rooms[id].group_id]`. On failure/no room: friendly name from `hass.states[entity]` matched case-insensitively to a room name, then its group. `label` = the entity's friendly name or the entity id.
    2. else `room`: case-insensitive room-name match → its group; `label` = `room`.
    3. else: the first group by (playing first, then `name` ascending); `label` = null.
    Never reads `selectedGroupId`. `group: null` with a non-null label means "not found".
  - `abstract class RoomEncoreCardBase extends HTMLElement` — shadow root with themed STYLES (`:root` vars mapped to `:host`; `dark` attribute when `hass.themes?.darkMode`, else light; no full height, no forced `--bg`). Members for subclasses: `protected session: CardSession | null`, `protected config: CardConfig`, `protected group: Group | null`, `protected state: HouseholdState | null`, `protected toast(text: string): void`, `protected abstract renderBody(): TemplateResult`, `protected onGroupChange(prev: Group | null): void` (no-op default). `setConfig(c)` throws `Error("entity must be a media_player entity")` when `entity` is set and doesn't start with `media_player.`, throws on a non-string `entry_id`, and restarts the session when `entry_id` changes. `set hass` acquires on first set, else `session.setHass`. `disconnectedCallback` → `release()`; `connectedCallback` re-acquires when hass is known. Renders: refused text / "Connecting to RoomEncore…" / `Room not found: <label>` / `renderBody()`, plus a `re-toast`. Listens on itself for `toast` (shows `detail`) and for `link-service`, `playlist-add`, `playing-more`, `group`, `more` (shows `Open RoomEncore to do that`, stops propagation).
  - `function registerCard(type: string, ctor: CustomElementConstructor, name: string, description: string): void` — `customElements.define` if not defined and push `{type, name, description, preview: true}` to `window.customCards`.
  - `static getStubConfig(hass)` on the base → `{ entity }` for the first `hass.entities` entry with `platform === "roomencore"` and id starting `media_player.`, else `{}`.

- [ ] **Step 1: Failing tests** in `base-card.test.ts` (define a tiny `test-re-card` subclass whose `renderBody` prints `group.name`):
  - `rejects a non media_player entity` — `setConfig({entity:"light.x"})` throws.
  - `entity resolves through registry and caches` — registry `media_player.kitchen → {unique_id:"r2", platform:"roomencore"}`, household with room `r2` in group `g2` → body shows g2's name; a second `hass` set sends no second `config/entity_registry/get`.
  - `entity falls back to friendly name` — registry `"fail"`, `states["media_player.kitchen"].attributes.friendly_name = "kitchen"` and room named `Kitchen` → its group.
  - `room name config` — `{room:"KITCHEN"}` → kitchen's group.
  - `missing room shows notice` — `{room:"Attic"}` → text `Room not found: Attic`.
  - `no room picks playing first then name, ignoring selection` — groups `B` playing, `A` idle; `session.store.select("A")` → body shows `B`.
  - `dark follows hass theme` — `themes.darkMode` true → `dark` attribute set; false → absent.
  - `reconnect re-acquires and releases cleanly` — remove then re-add element → still one active subscribe; remove → `unsub` called.
  - `unhandled events toast` — dispatch `playlist-add` from the body → `re-toast` message is `Open RoomEncore to do that`.
  - `getStubConfig picks first roomencore player` — `entities` with a `sonos` and a `roomencore` media_player → returns the roomencore one; none → `{}`.
- [ ] **Step 2:** `npx vitest run test/base-card.test.ts` → FAIL.
- [ ] **Step 3:** Implement `resolve-group.ts` and `base-card.ts` per the interfaces. Re-render on store `change` and on session `onChange`; call `onGroupChange(prev)` when the resolved group id differs.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(card): small card base with group resolution`.

### Task 3: Inline queue and the queue card

**Files:**
- Modify: `web/src/views/queue-view.ts` (`inline` prop)
- Create: `web/src/card/queue-card.ts`
- Test: `web/test/queue-view.test.ts` (add), `web/test/queue-card.test.ts`

**Interfaces:**
- Consumes: `RoomEncoreCardBase`, `registerCard` (Task 2); `QueueModel(api, groupId, onChange)`.
- Produces:
  - `re-queue` `@property({type:Boolean, reflect:true}) inline = false` — when true: no scrim, no close button, no swipe-to-close, the sheet is static and always shown (ignores `open`, not `inert`), panel is not `aria-modal`, height comes from the host.
  - `roomencore-queue` card: config `height?: number` (default 420, px); `getCardSize()` → 6. Owns `QueueModel` and `rev`; rebuilt in `onGroupChange`; `queue.sync(group.queue_version)` on change, `onQueueChanged` on the store's `queue_changed`.

- [ ] **Step 1: Failing tests:**
  - `queue-view.test.ts` `inline has no close or scrim` — `inline` set → no `.scrim`, no `[aria-label="Close queue"]`, panel not inert while `open` is false.
  - `queue-card.test.ts` `shows the resolved group's queue` — `{room:"Kitchen"}` → `GET /api/v1/groups/<kitchen group>/queue…` in `sent`; host height `420px`; `{height: 300}` → `300px`; `getCardSize() === 6`.
  - `queue card follows regroup` — push a state where kitchen's group id changes → a queue fetch for the new group id.
  - `actions use resolved group` — click play on row 2 → `POST /api/v1/groups/<id>/queue/2/play` in `sent`.
- [ ] **Step 2:** `npx vitest run test/queue-view.test.ts test/queue-card.test.ts` → FAIL.
- [ ] **Step 3:** Add `inline` to `re-queue` (skip the scrim and close button, static styles under `:host([inline])`). Implement the card: `renderBody` → `<re-queue inline .group .model .rev .actions style="height:${h}px">`. `registerCard("roomencore-queue", …, "RoomEncore queue", "One room's queue.")`.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(card): queue card and inline queue view`.

### Task 4: Now playing card

**Files:**
- Create: `web/src/card/now-playing-card.ts`
- Test: `web/test/now-playing-card.test.ts`

**Interfaces:**
- Consumes: Task 2 base; Task 3 `QueueModel` handling pattern; `re-mini-player` (`.group .actions`, fires `expand`, `queue`, `group`), `re-now-playing` (`?open .group .rooms .actions .queue .rev`, fires `close`, `queue`, `playing-more`), `re-queue` (`?open .group .model .rev .actions`, fires `close`).
- Produces: `roomencore-now-playing` card, `getCardSize()` → 2. Local `sheet: "player" | "queue" | null`.

- [ ] **Step 1: Failing tests:**
  - `shows mini player for resolved group` — `re-mini-player` with `.group.id` equal to kitchen's group.
  - `idle shows nothing playing` — group with no track → text `Nothing playing in Kitchen`, no mini player.
  - `expand opens now playing with rooms` — dispatch `expand` → `re-now-playing[open]`, `.rooms` are the group's rooms; `close` → not open.
  - `queue opens queue sheet` — `queue` from now playing → `re-queue[open]`, now playing closed.
  - `play button posts for resolved group` — click mini player's play → `POST /api/v1/groups/<id>/…` in `sent`.
  - `getCardSize is 2`.
- [ ] **Step 2:** `npx vitest run test/now-playing-card.test.ts` → FAIL.
- [ ] **Step 3:** Implement; the queue model is created lazily when the queue sheet first opens and rebuilt in `onGroupChange`. `registerCard("roomencore-now-playing", …, "RoomEncore now playing", "What one room is playing.")`.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(card): now playing card`.

### Task 5: Search card

**Files:**
- Create: `web/src/card/search-card.ts`
- Test: `web/test/search-card.test.ts`

**Interfaces:**
- Consumes: Task 2 base; `SearchModel(api, onChange)`; `re-search` (`.model .rev .group .actions`, fires `toast`, `open`, `more`, `link-service`); `re-music-detail` (`.api .item .group .actions`, fires `back`, `toast`); `re-playlist` (`.api .item .group .actions`, fires `back`, `toast`).
- Produces: `roomencore-search` card, `getCardSize()` → 6. Local `pushed: { kind: "music" | "playlist"; item } | null`. `open` with a `MusicItem` (`"ref" in detail`) → `re-music-detail`; a `MediaItem` with `kind === "playlist"` and `service === "Sonos"` → `re-playlist`; any other item → toast `Open RoomEncore to do that`. `back` → search again with the query kept. `SearchModel.stop()` on disconnect.

- [ ] **Step 1: Failing tests:**
  - `typing searches` — set query on the model via the `re-search` field → `searchAll` request in `sent` after debounce (fake timers).
  - `open music item shows detail in place` — dispatch `open` with a `MusicItem` → `re-music-detail` rendered, `re-search` not; `back` → `re-search` back with the same query.
  - `open Sonos playlist shows playlist view`.
  - `detail play uses resolved group` — `re-music-detail` `.group.id` is the resolved group id.
  - `getCardSize is 6`.
- [ ] **Step 2:** `npx vitest run test/search-card.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `registerCard("roomencore-search", …, "RoomEncore search", "Search music and play it in one room.")`.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(card): search card`.

### Task 6: Playlist card, bundle wiring, docs

**Files:**
- Create: `web/src/card/playlist-card.ts`
- Modify: `web/src/card/roomencore-panel.ts` (side-effect imports of the four card modules)
- Modify: `docs/integration.md` (new `## Small cards` section after `## Minimal example card`)
- Test: `web/test/playlist-card.test.ts`

**Interfaces:**
- Consumes: Task 2 base; `api.playlists(): Promise<MediaItem[]>`; `re-playlist` (`.api .item .group .actions`, fires `back`, `toast`).
- Produces: `roomencore-playlist` card, `getCardSize()` → 5. Config `playlist?: string` matched against `item.id` or `item.title`, case-insensitive. Playlists load once per session acquire. No `playlist` config (or `back` from a picked one): a picker listing the playlists by title; choosing one shows `re-playlist`. Configured playlist not found → `Playlist not found: <name>`. With a configured playlist the view has no back target (`back` is ignored).

- [ ] **Step 1: Failing tests:**
  - `playlist by title` — route `GET /api/v1/playlists` → two items; `{room:"Kitchen", playlist:"road TRIP"}` → `re-playlist` with `.item.title === "Road trip"`, `.group.id` = kitchen's group.
  - `playlist by id` — `{playlist:"SQ:7"}` → that item.
  - `picker without playlist` — no config → a button per playlist; click the second → `re-playlist` with that item; `back` → picker.
  - `unknown playlist notice` — `{playlist:"Nope"}` → text `Playlist not found: Nope`.
  - `bundle registers all cards` — importing `roomencore-panel` defines all four elements and `window.customCards` has entries with types `roomencore-now-playing`, `roomencore-queue`, `roomencore-search`, `roomencore-playlist` (plus the panel).
  - `getCardSize is 5`.
- [ ] **Step 2:** `npx vitest run test/playlist-card.test.ts` → FAIL.
- [ ] **Step 3:** Implement the card (`registerCard("roomencore-playlist", …, "RoomEncore playlist", "One playlist, ready to play in a room.")`); add the four imports to `roomencore-panel.ts`. Write `## Small cards` in `docs/integration.md`: one paragraph on shared connection and room resolution (entity → room, `room` name, else playing first), the shared options table (`entity`, `room`, `entry_id`), then a YAML block per card including `height` and `playlist`.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build:card` → all PASS; build output contains the four type names (`grep -c roomencore-playlist` on the built bundle ≥ 1).
- [ ] **Step 5:** Commit `feat(card): playlist card, bundle wiring and docs`.
