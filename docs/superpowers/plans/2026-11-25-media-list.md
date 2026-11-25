# Media list for dashboards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One server call, one HA response action and one small card that give dashboards favourites, playlists, recent plays and suggestions as playable sections with loadable covers.

**Architecture:** A new `GET /api/v1/media` route builds sections concurrently from the backend (favourites, playlists) and play history (recent, suggestions). The HA integration adds `roomencore.get_media`, which calls the route and adds a `cover` per item using the same art-URL helper as the art view. A new `custom:roomencore-media` card calls the route through the existing card proxy and plays on tap.

**Tech Stack:** Python 3 / FastAPI / pytest (server), Home Assistant custom component + voluptuous / pytest (integration), Lit + TypeScript (card bundle).

**Spec:** `docs/superpowers/specs/2026-11-25-media-list-design.md`

## Global Constraints

- Route: `GET /api/v1/media`, bearer token, any token may call it.
- `sections` names: `favorites, playlists, recent, suggestions`; default `favorites,playlists,recent`; order kept, duplicates dropped; unknown name → 422.
- `limit`: 1–50, default 12. `room_id` narrows only `recent` and `suggestions`; an unknown room filters to empty (decision 81), never 404.
- Titles (decision 82): `favorites` "Favourites", `playlists` "Playlists", `recent` "Recently played", `suggestions` "Usually played now".
- A failing or timed-out section (5 s) → `{"id", "title", "items": [], "error": "unavailable"}`; log the exception type only.
- Item keys always present: `title`, `subtitle`, `art_url` (may be null), `kind`, `queueable`. `ref` when known (decision 80). `uri`/`metadata` on favourites and playlists only. `recent`/`suggestions` keep `provider`, drop `played_at`, `rooms`, `score`.
- Never put the server token or HA access token in a cover URL; only the integration's art key.
- HA `MIN_SERVER` = `0.10.0`. Release version `0.10.0` for server, add-on, integration.
- Card policy row: `("GET", "/media", False, frozenset({"sections", "limit", "room_id"}))`.
- Card config: `entity` required, `room` optional, `sections` default `["favorites"]`, `limit` default 12, `columns` default 4 (2–8), `title` optional.
- Tests use FakeBackend, never real speakers. TDD: failing test first. Keep files small.
- Docs are written so a developer or an AI agent can build on the integration without reading code: exact request/response shapes, every field, copy-paste examples, error cases.

## Review Focus

1. A favourite with no resolvable ref (e.g. a radio station) must still be playable by uri and still carry `queueable: false`.
2. `sections=` empty string or `sections=favorites,,recent` (blank parts) — expected: blank parts ignored; all-blank → default.
3. Art URL with query characters (`&`, `?`) must be URL-encoded in `cover`, and an `https:` URL passed through untouched.
4. One section raising must not change the other sections' content or order.
5. Card in a room with no history: the recent section shows "Nothing here yet", not "Couldn't load".

---

### Task 1: Server `GET /media`

**Files:**
- Create: `server/src/roomencore/media/__init__.py` (empty)
- Create: `server/src/roomencore/media/sections.py`
- Create: `server/src/roomencore/api/media.py`
- Modify: `server/src/roomencore/app.py:126-136` (include the router on `protected`)
- Test: `server/tests/test_rest_media.py`

**Interfaces:**
- Produces: `SECTIONS: tuple[str, ...] = ("favorites", "playlists", "recent", "suggestions")`, `TITLES: dict[str, str]`, `async def build_sections(state, names: list[str], limit: int, room_id: str | None) -> list[dict]` where `state` is `request.app.state`.
- Produces: `parse_sections(raw: str | None) -> list[str]` (raises `ValueError` naming the unknown section) in `media/sections.py`.
- Consumes: `to_jsonable(await backend.get_favorites())` / `get_playlists()` as in `api/library.py`; `annotate_refs(payload, registry.ref_for_uri)`; `state.history.recent(limit, room_id)`; `shelves.suggestions(st.history, st.settings_store, st.store, st.registry, time.time(), limit, room_id)`; `play.to_item().to_json()` as in `api/history.py`.

- [ ] **Step 1: Write the failing tests** in `server/tests/test_rest_media.py` using the `client` fixture and `client.app.state.history.add(Play(...))`:
  - `test_default_sections` — `GET /api/v1/media` → 200, `[s["id"] for s in body["sections"]] == ["favorites", "playlists", "recent"]`, titles `"Favourites"`, `"Playlists"`, `"Recently played"`.
  - `test_unknown_section_422` — `?sections=favorites,bogus` → 422.
  - `test_limit_bounds` — `limit=0` and `limit=51` → 422.
  - `test_limit_truncates` — `?sections=favorites&limit=1` → `len(items) == 1` (FakeBackend has ≥2 favourites; add one if not).
  - `test_order_and_dedupe` — `?sections=recent,favorites,recent` → ids `["recent", "favorites"]`.
  - `test_blank_parts_ignored` — `?sections=favorites,,recent` → ids `["favorites", "recent"]`; `?sections=` → default ids.
  - `test_unknown_room_filters` — seed one play, `?sections=recent,suggestions&room_id=nope` → 200, both `items == []`, no `error` key.
  - `test_section_failure_isolated` — monkeypatch the favourites builder to raise `RuntimeError` → favourites `{"items": [], "error": "unavailable"}`; `playlists` unchanged and in place.
  - `test_item_shape` — favourites item has `title, subtitle, art_url, kind, queueable, uri, metadata` and `ref` when the registry knows the uri; recent item has `ref`, `provider`, and no `played_at`, `rooms`, `score`, `uri`.
- [ ] **Step 2: Run** `cd server && uv run pytest tests/test_rest_media.py -q` — expected: FAIL (404 / import error).
- [ ] **Step 3: Implement `media/sections.py`.** One async builder per section name in a dict; `build_sections` runs them with `asyncio.gather` over `asyncio.wait_for(builder(...), 5)` wrapped so any exception (including `TimeoutError`) logs `type(exc).__name__` and yields the error section. Favourites/playlists: `to_jsonable`, `annotate_refs`, slice `[:limit]`. Recent/suggestions: `to_item().to_json()` then pop `played_at`, `rooms`, `score`.
- [ ] **Step 4: Implement `api/media.py`.** `GET /media` with `sections: str | None = None`, `limit: Annotated[int, Query(ge=1, le=50)] = 12`, `room_id: str | None = None`; `ValueError` from `parse_sections` → `HTTPException(422)`. Register in `app.py`.
- [ ] **Step 5: Run** `uv run pytest -q && uv run ruff check` — expected: all pass, no lint.
- [ ] **Step 6: Commit** `feat(server): GET /media sections for dashboards`.

### Task 2: HA action, play by ref, policy row

**Files:**
- Create: `custom_components/roomencore/art_url.py`
- Modify: `custom_components/roomencore/art_view.py` (use the helper for any URL it builds), `services.py` (lines ~28, ~58–69, `_enqueue`, play, dispatch ~247, response-only tuple ~274), `policy.py` (~70), `services.yaml`, `strings.json`, `translations/en.json`, `const.py` (`MIN_SERVER = "0.10.0"`)
- Test: `integration-tests/tests/test_services.py`, `test_policy.py`, `test_art_view.py` (or a new `test_art_url.py`)

**Interfaces:**
- Produces: `cover_url(art_url: str | None, art_key: str) -> str | None` — `None` → `None`; `https:` → unchanged; `http:` → `"/api/roomencore/art?" + urlencode({"u": art_url, "key": art_key})`.
- Produces: action `roomencore.get_media` (response only) with fields `config_entry_id`, `sections` (list, `vol.In(SECTIONS)`), `limit` (1–50), `entity_id` (one `media_player`). Calls `GET /media?sections=<comma>&limit=&room_id=` (omit absent keys) and returns the reply with `cover` added to every item.
- Produces: `ITEM` accepts `ref` or `uri` (at least one required; `vol.Any`/custom validator), extra keys allowed. With `ref`: POST `/groups/{g}/queue/items` `{"ref", "mode"}`; otherwise POST `/groups/{g}/queue` as today.

- [ ] **Step 1: Write failing tests:**
  - `test_cover_url` — `None`→`None`; `"https://x/a.jpg"` unchanged; `"http://10.0.0.5:1400/getaa?s=1&u=x"` → starts with `/api/roomencore/art?u=` and contains `%26` and `key=<key>`.
  - `test_get_media_adds_cover` — fake client returns one section with an `http:` art item and one null-art item → response items have `cover` set accordingly; `art_url` unchanged; request path is `/media?sections=favorites%2Crecent&limit=5`.
  - `test_get_media_entity_maps_room` — `entity_id` → `room_id=<room>` in the query.
  - `test_get_media_rejects_unknown_section` — `sections: ["bogus"]` → `vol.Invalid`/`ServiceValidationError`.
  - `test_play_with_ref_posts_queue_items` — `roomencore.play` with `item: {"ref": "sonos:fav:3", "title": "x"}` → POST `/groups/<g>/queue/items` `{"ref": "sonos:fav:3", "mode": "play_now"}`.
  - `test_item_needs_ref_or_uri` — `item: {"title": "x"}` → invalid.
  - `test_policy_media_row` — non-admin GET `/media?sections=favorites&limit=3&room_id=r` allowed; an extra query key refused.
- [ ] **Step 2: Run** `cd integration-tests && uv run pytest -q` (use the command the suite already uses) — expected: new tests FAIL.
- [ ] **Step 3: Implement** the helper, action, ITEM change, policy row, yaml/strings/translations, MIN_SERVER.
- [ ] **Step 4: Run** the full integration suite — expected: all pass (254 + new).
- [ ] **Step 5: Commit** `feat(ha): get_media action, play by ref, media policy row`.

### Task 3: Card `custom:roomencore-media`

**Files:**
- Create: `web/src/card/media-card.ts`
- Modify: `web/src/card/roomencore-panel.ts` (import/register), card picker registration where the other small cards register
- Rebuild: `custom_components/roomencore/www/roomencore-panel.js`
- Test: the web test setup the other small cards use (`web/src/card/*.test.ts` if present)

**Interfaces:**
- Consumes: `base-card.ts`, card session (as `playlist-card.ts`), `haArtSrc(url)` from `web/src/art.ts`, `playRef` from `packages/client/src/api.ts:195`, the `/queue` uri call the panel uses, `GET /media` via the proxy.
- Config and layout: Global Constraints and spec "Card" section. Unknown section names dropped before calling; `sections` sent as a comma string; resolved room sent as `room_id`. Tap = play now on the card's group (ref → `playRef`, else uri). Load on `connectedCallback`, no polling. Empty → "Nothing here yet", error or 404 → "Couldn't load". Single section with no `title` → card header = that section's title.

- [ ] **Step 1: Write failing tests** for: config defaults and `columns` clamp (1→2, 9→8); unknown sections dropped; request query (`sections=favorites,recent&limit=12&room_id=…`); tap with ref calls `playRef` with `play_now`; tap without ref posts `/queue` with uri/metadata; empty vs error rows; missing cover shows the kind icon.
- [ ] **Step 2: Run** the web tests — expected: FAIL.
- [ ] **Step 3: Implement** the card, stub config and picker preview like the other small cards.
- [ ] **Step 4: Run** web tests, typecheck and the bundle build used for the other cards — expected: pass; bundle updated.
- [ ] **Step 5: Commit** `feat(card): roomencore-media cover grid`.

### Task 4: Docs and 0.10.0

**Files:** `docs/integration.md` (action, card, item play rules), `CHANGELOG.md`/changelog file the repo uses, version files bumped for 0.9.0 in `04983fe` (server, add-on `config.yaml`, integration `manifest.json`).

- [ ] **Step 1:** Document `GET /media` (query, full reply JSON, item fields table, how to play an item, errors), `roomencore.get_media` (fields, a full response example, a button-card and a script example), and the card config table — written so a developer or AI agent can use it without reading code.
- [ ] **Step 2:** Bump every file `git show --stat 04983fe` lists to `0.10.0`.
- [ ] **Step 3:** Run server, integration and web suites — all pass.
- [ ] **Step 4: Commit** `chore: release 0.10.0`.
