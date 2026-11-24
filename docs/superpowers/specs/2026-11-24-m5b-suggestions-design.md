# M5b — Play history and suggestions

Status: design, decided by the agent while the owner was away (see `docs/decisions-2026-11-24.md`).
Spec authority: `docs/specs/2026-11-17-roomencore-design.md` §2.6 (suggestions from our own
local play history, exposed as an API list and an HA action; Home shows recently played and
suggestions).

## Intent

Home should answer "what do I usually put on now?" in one tap, and HA automations should be
able to ask the same question ("play what we usually play at breakfast in the Kitchen"). All of
it is built from RoomEncore's own local history. No cloud and no service recommendations
are involved; those already arrive as provider shelves.

## Goals

- Record what was played, per group and rooms, in the existing SQLite file.
- `Recently played`: distinct items, newest first, which can be played again in one tap.
- `Usually played now`: items played often at this time of day on this kind of day, with
  recent plays weighted more.
- Both appear as the first two shelves on Home (web app and HA card) when they have items.
- HA actions `roomencore.get_recent` and `roomencore.get_suggestions` that return responses.
- The owner stays in control: a setting to turn recording off, and a way to clear history.

## Non-goals

- Learned models, embeddings, or a cross-household view. A simple weighted count is enough.
- Track-by-track history of a queue that RoomEncore started. The source (album, playlist,
  station) is the thing worth suggesting.
- Recording things we cannot play again. A row without a resolvable ref is dropped.
- Web UI beyond the shelves and the two settings controls.

## Anti-goals (failure even if it "works")

- History ever slowing down or breaking playback, the event loop, or Home.
- One album filling Recently played as twelve track rows.
- Suggestions that are just "the last thing played" again. Recency gets a weight, but time
  of day is the main signal.
- Growing without bound on disk.

## Approaches considered

1. **Record only RoomEncore-started sources (`SourceStarted`).** Simple and precise, with
   clean container refs. But it misses everything started from the Sonos or Spotify apps,
   which is a lot of real listening.
2. **Record only track changes seen in state.** Catches everything, but it makes
   track-level noise and loses the album or playlist context that makes a good suggestion.
3. **Both, with a session rule (chosen).** `SourceStarted` records the container and opens a
   "session" for that group. While a session is open, track changes in that group are not
   recorded. With no session, a track that has been playing for at least 30 s is recorded
   as an *external* play, mapped to a ref with `registry.ref_for_uri`. Rows that cannot be
   mapped are dropped.

## Design

### Recording (`server/src/roomencore/history/recorder.py`)

A `HistoryRecorder` task subscribes to `StateStore` the same way the automation engine
does. It is started and stopped in the app lifespan.

- **`SourceStarted(group_id, item_id, uri)`**:
  - Resolve a ref: use `item_id` when `parse_ref` accepts it, else `registry.ref_for_uri(uri)`.
  - Resolve display data with `registry.for_ref(ref).item(ref)` under a 5 s timeout, in a
    background task so the event loop never waits on it.
  - If the ref or item can't be resolved, drop the play and log at debug level.
  - Record with origin `roomencore`.
  - Open a session for the group.
- **`StateChanged`**: for each playing group whose track URI changed, start a 30 s pending
  timer (the clock is injected, so tests use a fake clock). The timer is cancelled if the
  track changes again or the group stops.
  - When the timer fires and the group has no open session, map the URI with
    `ref_for_uri`, resolve the item, and record it with origin `external`.
  - A session closes when another `SourceStarted` arrives for that group, or when the group
    has not been playing for 15 minutes in a row.
- **Rooms**: capture the group's member room **ids** at record time. This lets you ask
  "what's usually played in the Kitchen"; names are looked up at read time.
- **External albums collapse** (builder check Q1): `ref_for_uri` gives a *track* ref, so an
  album played from the Spotify app would otherwise write one row per track. Skip an
  external track if the newest external row in the same group is less than 2 hours old
  and has the same album and artist (compared as strings from `Track`). Store the album in
  a `context` column for this. The first track stands for the whole album.
- **Display fallback** (Q2): when `item()` fails (SMAPI mode raises `NotSupported`), use the
  data already in hand: `Track` title/artist/art for external plays, and the title from
  the started source for RoomEncore plays (look it up from the scene or automation
  `MediaItem` when it is passed through; otherwise use the group's track once it
  appears). Drop the play only when there is **no ref at all**.
- **Scene and automation sources** (Q3): these pass `MediaItem.id`, often a Sonos
  favourite id (`FV:2/14`) rather than a ref. Add a public
  `SonosLocalProvider.favourite_ref(fid) -> str | None` that returns the same ref as
  `_fav_item`, so favourite starts are recorded under the ref the favourites library
  shows. The recorder tries, in order:
  1. `parse_ref(item_id)`
  2. favourite mapping for `FV:` ids
  3. `ref_for_uri(uri)`
  4. drop
  Change `SourceStarted` to also carry an optional `title`/`art_url` (default None). The
  three call sites pass what they have.
- **Debounce**: if the newest row for the same `ref` and `group_id` is less than 30 minutes
  old, don't add a new row (a restart or skip-back counts once).
- **Setting** (Q6): `history_enabled` (default on), stored in `SettingsStore` as a new
  `history_enabled()` / `set_history_enabled()` pair. Changing it emits
  `settings_changed()`, and `GET /settings` includes it. The recorder reads the store on
  each event, so no cache is needed. When it is off, the recorder ignores events.

### Storage (`server/src/roomencore/history/store.py`)

Add a new migration to `db.MIGRATIONS` (append only):

```sql
CREATE TABLE plays (id INTEGER PRIMARY KEY, at REAL NOT NULL, ref TEXT NOT NULL,
  kind TEXT NOT NULL, title TEXT NOT NULL, subtitle TEXT, art_url TEXT, provider TEXT NOT NULL,
  group_id TEXT NOT NULL, rooms TEXT NOT NULL, origin TEXT NOT NULL, context TEXT)
```

Add a second migration that creates an index on `plays(at)`. `rooms` holds a JSON list of
room ids. `at` is a Unix timestamp in UTC.

`HistoryStore(conn)` follows the `AutomationStore` pattern:

- `add(play)`
- `recent(limit, room_id=None)`
- `plays_since(ts)`
- `clear()`
- `prune(now)`

Retention keeps 180 days and at most 20,000 rows. Prune at startup and then at most once
an hour, on insert.

### Suggestions (`server/src/roomencore/history/suggest.py`)

`suggest(plays, now, tz, limit, room_id=None, exclude_refs=())` is a pure function.

- Use plays from the last 90 days, filtered to `room_id` when given (the play's rooms
  include it).
- Convert each play's `at` into the household timezone, using `settings.location.tz(settings)`.
  When no location is set, that helper falls back to the host's local timezone.
- Score each play:
  - **Time of day**: compare the play's time to now, wrapping around midnight.
    - Within 60 minutes: 1.0.
    - Within 120 minutes: 0.5.
    - Otherwise: 0 (skip the play).
  - **Day type**: 1.0 when weekday/weekend matches today, otherwise 0.4.
  - **Recency**: `exp(-age_days / 30)`.
- Add the scores up per `ref`.
- Keep only refs that have qualifying plays on **at least 2 distinct local dates**. This
  stops a one-off play from being suggested.
- Drop `exclude_refs`. The API passes the refs now playing in the requested room, or in any
  group when no room is given.
- Sort by score, then by latest play, and return the top `limit`.
- The display data comes from the newest row for that ref.

### API (`server/src/roomencore/api/history.py`)

All routes require the bearer token, like every route except health.

- `GET /api/v1/history/recent?limit=20&room_id=` returns
  `{"items": [Item + {"played_at": iso8601, "rooms": [room_id]}]}`.
  - `limit` must be between 1 and 50.
  - The list is distinct by ref, newest first.
- `GET /api/v1/suggestions?limit=10&room_id=` returns `{"items": [Item + {"score": float}]}`.
  - `limit` must be between 1 and 50.
- `DELETE /api/v1/history` clears all history and returns 204.
- The recording on/off switch fits the settings API's existing shape. The builder follows
  how `/settings/country` is done: `PUT /api/v1/settings/history {"enabled": bool}`, and
  `GET /settings` includes `history_enabled`.

Items are normal `Item`s with real refs, so the existing play paths
(`POST /groups/{id}/queue/items`, shelf tiles) work without change.

### Home

`build_home` (or the `/music/home` route) puts local shelves **before** the provider
shelves:

1. "Usually played now"
2. "Recently played"

Each has provider `roomencore` and up to 12 items, and each is left out when empty. Home
must still respond if the history store raises an error. In that case, log it and skip the
shelves. Because the card already reads `/music/home`, it gets the shelves without new
card code.

### Web and client

- `packages/client`: add `recent()`, `suggestions()`, `clearHistory()` and
  `setHistoryEnabled()`, plus types.
- Web Settings: add a "Remember what's played" toggle and a "Clear play history" button
  with a confirm step. Editing settings stays admin-only, as it already is.
- The Home shelves render through the existing `re-shelf` component. The only web change is
  in Settings.

### Home Assistant

- Add `get_recent` and `get_suggestions` to `services.py`, `services.yaml`, `strings.json`
  and the translations, with `SupportsResponse.ONLY`. They take:
  - the integration target used by the other actions (config entry);
  - optional `entity_id` (a room media_player, mapped to `room_id` the way the existing
    actions do it);
  - optional `limit` (1–50, default 10).
- The response is `{"items": [...]}` as returned by the server.
- Add `policy.py` rows for the card:
  - `GET /history/recent` and `GET /suggestions` with query keys `limit` and `room_id`,
    not admin;
  - `DELETE /history` and `PUT /settings/history`, admin.
- Add tests in `integration-tests/tests/test_policy.py`.

### Tests (TDD, FakeBackend only)

- **Store**: migrations, add/recent distinct, room filter, prune by age and by count, clear.
- **Suggest**: table-driven cases:
  - wrap at midnight;
  - weekend vs weekday;
  - the 2-distinct-days rule;
  - exclude;
  - room filter;
  - timezone conversion.
- **Recorder** (fake clock + `StateStore`):
  - a source is recorded;
  - session suppression;
  - external track after 30 s;
  - a skip before 30 s is not recorded;
  - debounce;
  - an unresolvable ref is dropped;
  - the setting turned off records nothing.
- **API**: shapes, limits, 401 without a token, clear.
- **Home**: shelf order, and that a failing history store doesn't fail Home.
- **HA**: the services return the server response; policy rows.
- **Web**: Settings toggle and clear (with the existing test setup).

## Left to the builder

- Where the recorder lives in `app.py`'s lifespan, and how it shares the `Registry` and
  `SettingsStore`.
- Exact log wording, the timezone helper (reuse whatever automations use for "time"
  triggers), and how ISO timestamps are formatted.
- Whether `exclude_refs` matching also compares the now-playing track URI through
  `ref_for_uri`. Do it if it's cheap.
