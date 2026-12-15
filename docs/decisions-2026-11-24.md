# Decisions taken on 2026-11-24 (owner away)

You asked me to work through the roadmap alone and record what I decided, so it can be
corrected later. Each entry says what I decided, why, and how to undo it.

## Process

1. **Merged PR #13 (duplicate Sonos chip) and PR #12 (handoff notes).** Both were green.
2. **One release, not two.** The #13 fix ships together with M5b as **0.7.0**, so HA only
   restarts once. If M5b had not been ready today, I would have cut 0.6.1 instead.
3. **Next milestone: M5b (play history and suggestions).** This is item 4 in
   `docs/roadmap.md`, the first one not done yet.

## M5b design (`docs/superpowers/specs/2026-11-24-m5b-suggestions-design.md`)

4. **What counts as a play.**
   - A source RoomEncore starts (album, playlist or station, from the app, a scene or an
     automation) is recorded as the container.
   - A track started outside RoomEncore (Sonos or Spotify app) is recorded once it has
     played for 30 s, but only if we can map it back to a playable ref.
   - Tracks inside a queue that RoomEncore started are *not* recorded one by one.
5. **Debounce.** The same item in the same group within 30 minutes counts once.
6. **Retention.** History is kept for 180 days, up to a maximum of 20,000 rows, in the
   existing SQLite file.
7. **How suggestions are scored.** Plays are weighted by:
   - **Time of day:** within ±1 h counts 1.0, within ±2 h counts 0.5.
   - **Day type:** a play on the same kind of day as today (weekday or weekend) counts
     1.0; a play on the other kind counts 0.4.
   - **Recency:** the weight fades with a 30-day decay.

   Only plays from the last 90 days count. An item must have been played on at least
   **2 different days** before it is suggested. Whatever is playing now is left out.
8. **Home order.** "Usually played now" comes first, then "Recently played", then the
   service shelves. Each has up to 12 items and is hidden when empty.
9. **Privacy controls.** A "Remember what's played" switch (on by default) and a "Clear
   play history" button in Settings, both admin-only.
10. **HA actions.** `roomencore.get_recent` and `roomencore.get_suggestions` return a
    response. Each takes an optional room (`entity_id`) and a `limit`.

### Settled after a builder read the spec

11. **Album played from the Spotify app shows once.** An outside track is skipped when the
    group's last outside play is under 2 h old and from the same album and artist.
12. **Plays are not lost when details can't be looked up.** If the provider can't describe
    an item (SMAPI mode), the title and art we already have are used. A play is dropped
    only when it can't be mapped to anything playable.
13. **Scenes and automations that start a Sonos favourite** are recorded under the same
    item the Favourites library shows, so they can be played again from Home.
14. **Rooms are stored by id**, not name, so renaming a room keeps its history.
15. **Time zone.** Uses the household location's zone, or the server's own zone when no
    location is set.
16. **The on/off switch lives with the other settings** (`GET /settings` shows it).

### Settled while building

17. **No repeats between the two Home shelves.** An item already in "Usually played now" is
    left out of "Recently played" on Home, so the first screen isn't the same tiles twice.
    The `/history/recent` API and the HA action still return the full list. To undo, drop
    the filter in `history/shelves.py`.

## Release and follow-ups

18. **Small review findings are deferred, not fixed now.** The final review of M5b left a few
    minor items (listed in `docs/backlog.md` under "Play history"). None breaks playback or
    loses data, so they wait for a polish pass instead of holding the release.
19. **Released as 0.7.0, and the HA integration needs 0.7.0.** `MIN_SERVER` went up because
    `get_recent` / `get_suggestions` call endpoints that only exist from 0.7.0. An older
    server shows the usual "server too old" repair.
20. **PRs merged by hand.** GitHub auto-merge is turned off for this repo, so I merged green
    PRs myself with a merge commit, as before.
21. **The version bump goes through its own small release PR** (#15), then the tag sits on
    its merge commit, the same way 0.6.0 was tagged.

## Scene extras (0.8.0, `docs/superpowers/specs/2026-11-24-scene-extras-design.md`)

22. **Next item: Scene extras** (roadmap 5): crossfade, sleep timer and per-room EQ (bass,
    treble, loudness). Night mode, speech enhancement, sub/surround and balance are left out;
    the Sonos app covers those home-theatre settings.
23. **Every new scene field means "leave as is" when unset**, so existing scenes behave
    exactly as before. Scenes are JSON, so there is no database migration.
24. **The new values are read on a slow path.** They are read at start, on full refreshes,
    every 60 s, and right after RoomEncore changes them, not on every speaker event, which
    keeps event handling as fast as today. A change made in the Sonos app can take up to a
    minute to show. To undo: read them in `_read_household` on every refresh.
25. **The sleep timer is also usable on its own**: in Now playing (Off/15/30/45/60/90 min),
    as an HA action, and as an automation action ("Sleep timer"). That covers the
    "sleep timer as an action" part of roadmap item 8.
26. **EQ lives in the volume panel**, per room, with a Reset button (bass 0, treble 0,
    loudness on).
27. **The new HA actions and API routes are open to any HA user**, like volume, not admin-only.
28. **One room failing its EQ doesn't stop a scene.** It is logged and the scene plays on.

### Settled after a builder read the spec

29. **Crossfade and the sleep timer apply to every scene**, with or without a source, and
    the sleep timer is set last. Failures are logged, not fatal.
30. **A scene's sleep timer is 1–1439 min**; the API/HA action take 0–1439 with 0 = off.
31. **HA shows `sleep_timer_end` (a time), not "seconds remaining"**, so the attribute
    stays correct between updates. To undo: compute remaining seconds in `media_player.py`.
32. **Speakers that can't do EQ** get `eq_supported: false` and no EQ controls.
33. **HA `set_eq` must set at least one value.**

### Settled during build and review

34. **Bass 11 is rejected as 422 by the API and 400 by scene validation.** Both fit "400 or
    422"; changing it means one test.
35. **`POST /sleep-timer` needs the `minutes` key** (null or 0 clears). An empty body or a
    typo'd key now gives 422 instead of silently clearing the timer.
36. **Escape in the sleep sheet closes just the sheet**, not the player.
37. **Left for later (small, logged in review):** a timer that just ran out can show for up
    to 60 s; EQ values read on up to three paths at once; a quick set may briefly flicker
    back on the next read. None changes what you see for more than a moment.

### Release

38. **Released as 0.8.0, and the HA integration needs 0.8.0.** `MIN_SERVER` went up because the
    new HA actions (`set_sleep_timer`, `set_crossfade`, `set_eq`) call routes that only exist from
    0.8.0. As before, the bump went through its own release PR (#18) and the `v0.8.0` tag sits on
    its merge commit.

## Small HA cards (`docs/superpowers/specs/2026-11-24-small-cards-design.md`)

39. **Next item: small HA cards** (roadmap 6), as the first item not done yet.
40. **Four cards in the existing bundle:** `custom:roomencore-now-playing` (mini player that
    opens the full Now playing), `custom:roomencore-queue`, `custom:roomencore-search` and
    `custom:roomencore-playlist` (one playlist by title/id, or a picker). They ship in the same
    `roomencore-panel.js`, so the integration's `frontend.py` does not change. To undo a card:
    drop its file and its import.
41. **All cards on a page share one connection** per HA login and RoomEncore entry (one state
    load, one subscription). The panel uses the same shared session. Each card picks its own
    room and never changes the room the panel has selected.
42. **Which room a card controls:** `entity` (the room's `media_player`), else `room` (room name),
    else the first group (playing first). A room that can't be found shows "Room not found".
43. **Cards follow the HA light/dark theme** (the panel keeps its dark House look). YAML config
    only, no visual editor yet; each card has a stub config so it can be added from the card
    picker.
44. **No server or integration change and no `MIN_SERVER` bump.** None of the views the cards
    use has admin-only controls, so the cards have no admin handling; the server still refuses
    admin-only routes.
45. **Docs:** each card's YAML is in `docs/integration.md` under "Small cards".

### Settled after a builder read the spec

46. **Entity → room goes through HA's entity registry.** The `media_player` has no room id
    attribute, but its registry `unique_id` is the room id, so a card asks
    `config/entity_registry/get` once per entity (cached), and falls back to matching the
    entity's friendly name to a room name. No integration change. To undo: add a `room_id`
    attribute in `media_player.py` and read it instead.
47. **The shared session owns the store.** The panel gets a view of it whose `stop()` does
    nothing, so closing the panel's view doesn't cut the cards' live updates. The session runs
    the 30 s retry after a refused connection for everyone.
48. **A card without a room picks its own** (playing first, then by name) and never reads or
    changes the room selected in the panel.
49. **The queue card shows the queue inline** (new `inline` option on the queue view: no close
    button, no dimmed background).
50. **Each card keeps its own queue/search state**, rebuilt when its room's group changes. Only
    the connection, store and actions are shared.
51. **Several RoomEncore servers:** a card without `entry_id` uses the default one, like the panel.

### Settled while planning (`docs/superpowers/plans/2026-11-24-small-cards.md`)

52. **The 30 s retry after a refused connection has no timer.** The session notes when it was
    refused, and the next `hass` update after 30 s restarts the store. HA sends `hass` updates
    often, so this retries about as soon as a timer would, and nothing is left running.
53. **The search card opens albums/artists in place** (`re-music-detail`, the `pushed` event);
    every other result, and "more", shows "Open RoomEncore to do that". (amended: ruling C7)
54. **A failed entity lookup is cached too**, so a card doesn't ask HA again on every update; the
    friendly-name fallback is used instead.
55. **A configured playlist that can't be found shows "Playlist not found: X"** with no back
    button. Without a configured playlist, the picker's back returns to the list.
56. **Cards show a live preview in HA's card picker** (`preview: true`).

### Settled while building and releasing small cards (0.9.0)

57. **Build rulings C1–C10 are kept as made.** They are listed in PR #20. In short:
    - The queue card renders `<re-queue inline open>`.
    - The store resets `authRequired` on start.
    - The session waits for the art key.
    - The queue and now-playing cards share `queue-holder.ts`.
    - `re-playlist` gets `noBack`.
    - Group resolution is synchronous and cached.
    - The light and dark tokens follow HA's `dark` flag.

    Undo: revert the commits named in PR #20.
58. **A failed playlist load shows an error row with Retry**, not "No playlists". The final review found this.
59. **The now-playing card's room-name tweak was left out.** It was an optional final-review item with no concrete fix, and the card shows the room already.
60. **Released as 0.9.0 with no `MIN_SERVER` bump**, since the server and websocket are unchanged. PR #20 (feature) and PR #21 (release) were merged with merge commits, and `v0.9.0` is tagged. The owner approved both merges and the release beforehand.
61. **0.9.0 installed on HA (2026-11-25):** add-on files copied to `<ha-addons>/roomencore`, app updated to 0.9.0, integration replaced from the release zip, HA restarted. Health shows 0.9.0 and the log has no RoomEncore errors. Undo: the 0.8.0 integration backup is in the session scratchpad (`rel090/backup-080`); reinstall it and the 0.8.0 add-on files.
62. **The small cards went on `scratch-dashboard`, not on the House Music page.** A new sections view `small-cards` holds all four cards on Bathroom. The House Music page keeps the full panel (the owner's guard: it must never be dropped). Checked in the browser with nothing played: all four render live, and the console shows no errors. Undo: delete the `small-cards` view.

## Media list for dashboards (`docs/superpowers/specs/2026-11-25-media-list-design.md`)

63. **One server route, `GET /api/v1/media?sections=&limit=&room_id=`, returns its results as sections.** The default sections are favourites, playlists and recent. `limit` is 1–50, default 12. A section that fails comes back with `error: "unavailable"` and does not fail the whole call. Why: dashboards need one round trip, and a slow or broken provider shouldn't blank the rest. Undo: drop the route; the existing per-list routes stay.
64. **No sensor entities that hold item lists.** Large attributes bloat the recorder and run into HA's state size limits. Response actions are the supported way to get lists.
65. **HA action `roomencore.get_media` adds a `cover` to each item.** For `http:` art, `cover` is `/api/roomencore/art?u=…&key=<art key>`. `https:` art is passed through, and an item with no art gets `null`. The raw `art_url` is kept. Only the art key goes into the URL, never a token. Why: a dashboard card can then use `cover` as `<img src>` as it is.
66. **New card `custom:roomencore-media`.** It shows a grid of cover tiles from the chosen `sections` (default `[favorites]`), with `limit` (12) and `columns` (4, range 2–8). Tapping a tile plays the item now on the card's group. Items marked non-queueable are hidden. It refreshes on start and on the existing change events, with no polling.
67. **Card proxy policy row `GET /media` is open to any HA user**, with the query keys sections, limit and room_id. It is a read, like `/library/favorites`.
68. **The integration needs server 0.10.0 (`MIN_SERVER` 0.10.0).** Release as 0.10.0.
69. **The media card goes on `scratch-dashboard` view `small-cards`, on Bathroom, showing favourites and recent.** The House Music page stays unchanged.
70. **One item shape across sections.** Every item has `title`, `subtitle`, `art_url`, `kind` and `queueable`. It has `ref` when the server can name it (favourites and playlists through `annotate_refs`, the same as the queue route; recent and suggestions always have one), and `uri`/`metadata` for favourites and playlists. Why: one tap path for every tile. Undo: split the shapes per section.
71. **`roomencore.play` / `enqueue` accept `item.ref`.** The `item` schema takes `ref` or `uri`. A ref posts to `/groups/{g}/queue/items`, a uri to `/queue` as before. Why: recent and suggestions have no uri, so `get_media` items must stay playable.
72. **Revises 66: stations stay in the grid.** The card only plays now, and play-now works for non-queueable items (stations). Why: hiding them would drop most radio favourites.
73. **Revises 66: the card loads on start and when it is reconnected (view switch).** No new server events. Why: no favourites/playlists change events exist, and adding them is out of scope.
74. **Covers:** the card uses `haArtSrc`; the HA action builds `cover` with one helper in the integration, shared with the art view's key.
75. **Sections run concurrently with a 5 s timeout each**; a timeout counts as `error: "unavailable"`. History reads run inline (sqlite).
76. **`room_id` narrows only recent and suggestions.** Favourites and playlists come from the backend default, as the existing routes do.
77. **Unknown section names:** 422 on the server and `vol.In` in HA; the card drops unknown names before calling.
78. **The card passes its resolved room as `room_id`** when it has one.
79. **Against an older server (404 on `/media`) the card shows "Couldn't load".** The HA action is covered by `MIN_SERVER` 0.10.0.
80. **Favourites and playlists get `ref` through `annotate_refs`.** A tile plays by ref when it has one and by uri otherwise, so a favourite the registry can't name still plays.
81. **An unknown `room_id` filters `recent`/`suggestions` to empty lists, not a 404.** This matches `/history/recent`. The spec is fixed to say so.
82. **Section titles are fixed English strings:** "Favourites", "Playlists", "Recently played", "Usually played now", matching the web app's Home.
83. **Docs are written for developers and AI agents** (owner request, 2026-11-25): exact request and response shapes, a table for every field, copy-paste examples and the error cases, so nobody has to read code to build on the integration.
84. **No changelog file in the repo.** There is none today; 0.10.0 release notes go in the GitHub release body. Undo: add a root `CHANGELOG.md` and back-fill from the GitHub releases.
85. **Docs follow the code for `recent`/`suggestions` item fields.** They are music-v2 `Item`s: `playable`/`browsable`/`provider`, no `queueable`/`uri`/`metadata`. Favourites/playlists the registry can't name carry `raw_ref` and play by `uri`. The Task 1 shape was reviewed clean, so the spec was corrected, not the code. Undo: add `queueable` to those items in `sections.py` and the docs.

### New owner requests (2026-11-25), added to the roadmap after the media list

- Refine the HA dashboard linked to "House" (not the other dashboards).
- A better, phone-friendly Apple Music sign-in.
- Extra functions and a design refinement of the RoomEncore web app.
- Full API docs, user guides and an HA integration guide, written so a developer or an AI agent can build on them easily.
- When the usage limit is hit, resume once it frees.

## After 0.10.0 (2026-11-25)

86. **History never stores a raw ref id as a play title.** The doubled ref `spotify:album:spotify:album:…` is correct (`provider:kind:id`, where the Spotify id is a full URI). The bug: over the Sonos link (`SmapiProvider`) item lookup raises NotSupported and play-by-ref passes no title, so the recorder used the id as the title. Now it uses the playing album (album refs) or track title (track refs), and otherwise a label such as "Spotify album". Old rows whose title equals the ref id read back as that label. Not released yet; it ships with the next release. Undo: revert the fix commit on `fix/history-raw-ref-title`.
87. **The roadmap is `docs/roadmap.md`, not an HTML artifact** (owner request). The handoff points to it. Undo: republish the artifact and restore the link.

## Automation extras (2026-11-25)

88. **Item 8 is built in small slices; Sonos alarm import is deferred.** The owner asked to skip alarm import for now and build it later, and to build the rest. To keep each session's context small, item 8 ships as slices 8.1–8.6 (skip reasons, duplicate + test run, away mode, ungroup on TV + restore grouping, templates + HA presence blueprint, release 0.11.0), each with its own short spec, plan, TDD and PR. Presence stays in HA (a blueprint calling `roomencore.run_automation`), not a RoomEncore trigger. Undo: put "Import Sonos alarms" back under item 8 in `docs/roadmap.md` and `docs/roadmap.md`.
89. **A skip is a run-log row with a `skipped` reason** (slice 8.1). One migration adds `automation_runs.skipped TEXT`; a skip has `ok` false and `error` null. Undo: drop the column use and `add_skip`; old rows are untouched.
90. **Only cooldown and condition skips are logged**, not the loop guard (already running or the 2 s settle). Those are echoes of the automation's own actions and would bury real entries. Undo: call `add_skip` in the loop-guard branch of `Engine._fire`.
91. **Runs and skips are capped separately, 50 each per automation**, so a chatty trigger can't push real runs out of the log. `/runs` returns the newest 50 of both, so a burst of skips can still hide real runs from view (they stay stored, and `last_run` is unaffected). Undo: trim on all rows again.
92. **`last_run` ignores skips**, so the list's failure line and the HA switch's `last_run` attribute keep meaning "the last real run". Undo: drop the `skipped IS NULL` filter.
93. **The run log shows in the automation editor** (newest 20 rows), so it needs edit rights to open, like the editor. Undo: remove `re-run-log` from the editor.
94. **A test run runs the editor's unsaved draft** (slice 8.2, owner's choice). It ignores enabled, cooldown and conditions like a manual run, but reports each condition's state now and `would_run`. HA tests saved automations only. Undo: drop `POST /automations/test` and the editor button.
95. **A duplicate is disabled and named "<name> copy"**, so two copies of a timed automation never both fire before the user edits one. Undo: keep `enabled` from the original in `AutomationStore.duplicate`.
96. **Test runs are not logged and send no `automation_ran` event.** A draft isn't saved, and HA automations listening for runs shouldn't fire on a test. Undo: call `add_run` / `automation_ran` in `Engine.test`.
97. **A test answers within 8 s.** If actions are still going it returns `done: false` and the run carries on, so HA's 10 s client timeout is never hit. Undo: await the run fully.
98. **HA policy: duplicating and draft tests are admin, testing a saved automation is not**, matching create (admin) and run (not admin). Undo: flip the rows in `policy.py`.
99. **Away mode is one server setting that skips every triggered run with reason `away mode`** (slice 8.3). The check sits after the loop guard and before cooldown, so it logs like other skips and doesn't consume cooldown. Manual, Shortcuts, HA `run_automation` and test runs ignore it, so a presence blueprint can still run a "welcome home" automation. Undo: drop the check in `Engine._fire`.
100. **Away mode is toggled from the automations list and an HA switch** (`switch.roomencore_away_mode`), not the settings sheet, since that is where people look for automations. Undo: move the switch to `re-settings`.
101. **Toggling away mode from the HA panel is not admin**, like enabling a single automation. Undo: flip the `PUT /settings/away` row in `policy.py`.
102. **Ungroup with no rooms means all grouped rooms** (slice 8.4), like `pause`. "All" unjoins members only and leaves each coordinator in place, so music doesn't hop rooms (review finding). Undo: make `ungroup.rooms` required again.
103. **Ungroup saves the grouping it breaks in one in-memory slot on the engine; `restore_grouping` replays and clears it.** A no-op ungroup doesn't overwrite the slot, so a repeated "TV on" keeps the original grouping. Not persisted: a restart between TV on and off loses it. Undo: drop `Engine.saved_grouping` and the `restore_grouping` action.
104. **Restore regroups only rooms still present**; a missing coordinator is replaced by the first present member, and a group left with fewer than two rooms is skipped. Undo: fail the run instead.
105. **Automation templates live in the web app, not the server** (slice 8.5a). A static list builds a pre-filled draft from the house's rooms and scenes; the editor opens it as a new automation. HA has blueprints instead (8.5b). Undo: delete `automation-templates.ts` and the chooser.
106. **Templates fill room fields with the first room and leave music unset**, so the user must pick music before saving and is nudged to check the room. Undo: leave room fields empty too.
107. **"New" opens a chooser (Blank + templates)** rather than a separate "From template" button, so the header stays one button. Undo: restore the direct `edit(null)` and add a second button.
108. **Presence-driven away mode is an HA blueprint, not server logic** (slice 8.5b). The blueprint watches a zone's person count and flips `switch.roomencore_away_mode`; the server stays presence-agnostic. Undo: delete `blueprints/automation/roomencore/`.
109. **The blueprint keys on `zone.home`'s count (numeric_state), not on person entities**, so a person moving between other zones never resets the leave timer. Undo: switch to person state triggers with `match: any`.
110. **Optional leave/arrive automations are run buttons (`roomencore.run_automation`)**, run before away mode turns on and after it turns off. Manual runs ignore away mode anyway (8.3), so the order only matters for the run log. Undo: drop the two inputs.
111. **Docs are hybrid: a generated `docs/api/openapi.json` plus a hand-written `docs/api.md` and guides** (slice 8a.1). Generated alone lacks response shapes, examples and errors (decision 83); hand-written alone drifts. Undo: drop the export script and its test.
112. **The OpenAPI freshness test ignores `info.version`**, so a release bump doesn't fail it. Undo: compare the whole dict.
113. **A test requires a `### METHOD path` heading in `api.md` for every route, and a heading for every websocket message type**; stale headings fail too. Undo: delete `test_docs_api.py`.
114. **Each fact has one home; the guides take over user content from `README.md`**, which keeps a pitch, a quick start and links. Undo: restore the old README.
115. **`docs/integration.md` stays the HA reference; its REST summary becomes a link to `api.md`.** Undo: restore the summary list.

## House dashboard (2026-11-26)

116. **The panel pads its pages by the measured height of the dock (`--dock-h`), not a fixed guess**, so no dead space sits under the mini-player on any device. Undo: restore the fixed bottom padding.
117. **The panel's layout follows its own width: a container query switches to the wide layout at 700px, sizes are fluid, and the page heading sits in the header row**, so headings no longer hide under the group pill and the same card works on phone, iPad and desktop; the host also pulls over HA's bottom safe-area padding so the page reaches the bottom edge on iPhone. Undo: go back to viewport media queries and the old height rule.
118. **The House dashboard's Music card uses RoomEncore entities; TV sound stays on the Sonos entities**, since RoomEncore has no TV-audio controls yet. Undo: point the card back at the Sonos entities.
119. **The Sonora view is removed and the dashboard title becomes "House dashboard"; the URL `/house-dashboard` stays**, so bookmarks and the HA app keep working. Undo: restore the view from the backup and the old title.
120. **House suggestions are the existing music home shelves (`GET /api/v1/music/home`), shown under the rooms on the house Music page**, so no new suggestion engine or endpoint is needed and the card and app show the same items. Undo: drop the section from the house home.
121. **Sub and surround levels live on the room state (`sub_gain`, `surround_tv`, `surround_music`, `null` when absent) and on the room EQ endpoint**, overriding the spec's "no home theatre settings in early milestones" for these three levels only; the EQ panel shows a slider only for a level the room has. Undo: remove the fields and sliders.
122. **The playlist overview is a cover grid of the Library's Sonos playlists, in the house layout only; the card keeps rows**, since covers read better on a wall tablet and the small cards have no room. Undo: drop the `house` branch in the Library.
123. **Search's service picker is a chip row of connected providers that can search, shown with two or more, and not remembered**, so a search never silently stays narrowed on the next visit. Undo: remove the chip row; all searches go to every service again.
124. **The audio format lives on the group (`Group.audio_format`, `null` when unknown), read from the TV input only while the group plays the TV and from the track's DIDL `res` (mime type, bitsPerSample, sampleFrequency) or URI extension otherwise**, so the badges follow the coordinator and no service API is called; the mime type wins over the extension. Undo: drop the field and `audio_format.py`.
125. **Badges are a fixed set and nothing is guessed: TrueHD, DTS, ambiguous `audio/mp4`/`.m4a` and lossy codecs get no badge; lossless with unknown depth and rate is "Lossless"**, since a wrong "Hi-Res" is worse than none. Undo: widen the rules in `for_tv`/`for_track`.
126. **The HA attribute `audio_format` is the badges list (`[]` when known with no badge, `null` when unknown), not the whole object**, so templates and conditions stay simple; the full object stays on `/state`. Undo: pass the object through.
127. **Chips show only on now playing (the sheet the app, the card and the panel share) and the house stage, after the artist line; not in the mini player or room lists**, which have no room for them. Undo: call `formatBadges` in more views.

## Device layouts (2026-11-26)

128. **The app's layout is measured from its own width and visible height, never the user agent: wide from 1024px; split at 600–1023px with height 500px or more; compact under 360px, or under 600px when the height is below 1.6 × width; phone otherwise** (slice 8a.3a), so the dual-screen phone closed is compact, open is split, and a phone turned sideways stays phone. `re-app` reflects it as a `layout` attribute. Undo: delete `device-layout.ts` and `layout-styles.ts`.
129. **The HA panel (House mode) keeps its own 700px container design and only gains compact sizing**, so the House dashboard look from 8a.2a is unchanged; a Duo open in the HA app gets the House phone layout. Undo: let `panes` ignore `house`.
130. **Split and wide show Home on the left and the tab on the right (the queue inline on the Home tab), and hide the mini player**, since now playing is always in view. Undo: render the single pane for every layout. (The 'hide the mini player' half is superseded by 166.)
131. **Wide has a 200px side menu instead of the bottom tab bar, content capped at 1200px and gutters of `clamp(16px, 3vw, 40px)`**, so a large window doesn't stretch rows edge to edge. Undo: drop the wide block in `layout-styles.ts`. (The side menu moved to the right edge in 163.)
132. **The header height (`--head-h`) is measured in every mode, not only House**, so sticky columns and sheets sit under the real header. Undo: measure only in House mode again.

## Editable Home (2026-11-26)

133. **A Home section is a kind (`recent`, `suggestions`, `playlists`, `favourites`) plus a provider. Play history is the pseudo-provider `roomencore` ("Play history")** (slice 8a.3b), so one list says both what shows and where it comes from. Undo: drop `home_layout.py` and build Home from every provider again.
134. **Shelves carry a `section` tag, and Home filters each provider's existing `home()` by it.** No new provider methods; playlists and favourites come from `library()`, capped at 20 and titled "{Provider} {kind}". Undo: remove the tag and the library sections.
135. **With nothing stored, the default layout is computed live and matches the old Home**: history suggestions and recent, then each provider's recent and suggestions in registry order. So a new service shows up on its own until the user customises. The one change is that Apple's "Recently played" now comes before its station. Undo: hard-code the old order.
136. **The layout is one household-wide setting (`home_layout`), edited with `GET`/`PUT`/`DELETE /settings/home`. It holds at most 20 sections, an empty list hides everything, DELETE resets, and every change sends `settings_changed`**, the same as the other settings. Undo: delete the route and the key.
137. **PUT rejects duplicates and kinds a provider doesn't offer (400). Stored sections whose provider is later disconnected or removed are kept and render nothing, and malformed stored entries are dropped on read**, so reconnecting a service brings its section back. Undo: prune on read.
138. **The editor sits in Settings › Home and saves each change at once. On failure it shows an alert and reloads, and it is read-only without settings rights.** The startup page you pick is out of scope (roadmap backlog). Undo: remove `re-home-editor`.

## Spotify library through the Sonos link (2026-11-26)

139. **Spotify linked only through Sonos gets `library` by SMAPI browse (`getMetadata`), with the kinds `playlists`, `albums` and `tracks`, the same names as the developer-app backend** (slice 8a.3c), so the Library tab, Home's playlists section and saved tabs work whichever backend is active. Undo: drop `LIBRARY` and `library()` from `SmapiProvider`.
140. **The library folders are found by matching titles, then ids ("Your Library"/"library"/"my music" to step in; "playlist", "album", "liked songs"/"songs"/"tracks"/"saved" or ids with `collection`), library children before root children, and the map is cached once anything matches**, since the service's container ids are undocumented and may be localised. A kind with no folder is an empty page, not an error. Undo: hard-code ids in `smapi_library.py` once seen on a real account.
141. **Sonos-link library pages are 50 items with the next index as the cursor; "a full page means there may be more"**, because SoCo drops the SMAPI total. The last page can be an empty extra request. Undo: read the raw response for `total`.
142. **The `spotify` slot reports the active backend's `library_kinds` (it hid them for the Sonos link). With both linked, the developer app stays active for everything**, as it has the richer library and refs are equal. Undo: restore the `is self.web` check.
143. **The web app labels the `tracks` kind "Liked songs"; other kinds stay capitalised**, since `tracks` is Spotify's saved tracks on both backends and Apple uses `songs`. Undo: remove `KIND_LABEL` in `library-view.ts`.

## Party queue and phone pairing, M6 (2026-11-26)

144. **One party at a time, stored in SQLite: a room, one music service guests search, a join code, approval on/off, `max_waiting` (default 3) and an optional `max_total` per guest.** Starting a new party replaces the old one and its guests; "new link" rotates only the code. Undo: drop `party/` and the routes.
145. **Guests get their own bearer token from the public `POST /party/join {code, name}`; it works only on `/guest/*`, and the API token is never handed out.** Ending the party revokes every guest token (only a hash is stored). Undo: remove the guest dependency.
146. **Guest songs are appended to the end of the room's Sonos queue, never play-next or replace.** Undo: add a mode to the party settings.
147. **"Waiting" counts a guest's songs still ahead of the current track in the Sonos queue, plus pending ones; `max_total` counts everything queued or pending in the party.** Checked against the live queue at each add, so a song stops counting once it plays or the host removes it. Undo: count by status only.
148. **Guests search tracks only, on the party's service, through the existing search.** No albums or playlists (one song at a time, as the design spec says). Undo: widen `kinds`.
149. **Join is rate-limited to 10 per minute per client IP (429 `rate_limited`), and names are 1–30 characters.** Undo: drop the limiter.
150. **Moderation is approve, reject, remove (also deletes it from the Sonos queue if still waiting) and block; blocking rejects that guest's pending songs and makes their token return 403 `blocked`.** Undo: drop the routes.
151. **Guests poll `GET /guest/party` every 5 seconds; there is no guest websocket.** Keeps the guest surface tiny. Undo: add a guest ws later.
152. **Hosts get a `party_changed` websocket event on any party, guest or request change.** Undo: poll instead.
153. **QR codes are drawn in the browser from `qrcode-generator` (MIT, no deps) wrapped in one `qr.ts`, shared by the web app and the HA card.** The server makes no images. Undo: swap the helper.
154. **Join links use the optional `public_url` setting, else the URL the host is using.** So a host on `localhost` or HA ingress can set the LAN address guests reach. Undo: always use the request URL.
155. **Phone pairing: a signed-in device asks for a 6-digit code (5 minutes, single use, at most 5 live) and shows it with a QR of `<base>/#pair=<code>`; the new phone claims it at the public `POST /pairing/claim` and gets the API token.** Undo: remove the routes; pasting the token stays.
156. **Claiming is limited to 5 failed tries per minute per IP, and 20 failed tries in total cancel all live codes.** A 6-digit code is guessable otherwise. Undo: relax the limits.
157. **HA exposes the party routes through the integration: start, end and settings need admin; approve, reject, remove and block don't. Pairing routes are not exposed through HA.** Undo: edit `policy.py`.
158. **The House dashboard gets the party QR from a `custom:roomencore-party` card, which needs the M6 server and integration on HA.** Undo: remove the card from the dashboard.

## App layout (2026-11-26)

159. **The backdrop look is a per-device setting (`roomencore.appearance`, Artwork by default, Plain = house mode's backdrop), applied as `re-app[backdrop]` and ignored by the HA panel**, because a phone and a wall tablet may want different looks and `[house]` also changes glass and sizing. Undo: drop `appearance.ts`, the attribute and the Settings row.
161. **The PWA has four destinations, Home, Library, Discover and System; Search is a button in the header (or first in the wide side menu), not a tab.** Search is used often but from anywhere, and Discover and System need a place. Undo: restore the Search tab.
162. **The HA panel keeps Playing / Search / Library.** It is a card with little room, and its House design from 8a.2a stays as it is. Undo: use the four destinations there too.
163. **The wide side menu moves to the right edge, with Search first.** The thumb and the content both read better with the menu on the right; this supersedes "on the left" in decision 131. Undo: flip the wide block in `layout-styles.ts` back.
164. **The wording rule allows borrowing structural layout patterns (where navigation, the mini player and sections sit), still never Spotify's or Sonify's look, logo, colours, icons, wording or assets.** The old ban on "layouts" ruled out a plain tab bar. Undo: restore "layouts" to the ban in `PRODUCT.md` and `web/DESIGN.md`.
165. **Spacing gains `--s6` (32px) and `--s7` (48px).** The new pages need larger gaps than the old scale had. Undo: remove the two tokens.
166. **The mini player shows on every tab: a pill on compact and phone, a bar with transport and volume on split and wide.** This supersedes the "hide the mini player" half of decision 130. Home's now-playing card shows only in the split/wide Home pane. Undo: restore `tab !== "home" && !panes` and the card on every Home.
167. **The connection state lives in the status corner on the room pill, not in a banner.** Undo: restore the banner.
168. **Library keeps 8a.3d's service tabs on top and the kind switch becomes chips; the Music services row became a button at the end of the tab row; All shows the Sonos kinds as chips; no new sorts.** Undo: restore the `.seg` row and the full-width services row.
169. **"Radio" is the Sonos favourites with `queueable: false`; the section hides when there are none.** The API has no radio listing, and favourites already carry stations. Undo: show the section always, with an empty note.
170. **Discover repeats nothing from Home or Library's All tab: it shows Radio, one stations shelf per connected service that lists a `stations` kind, and Music services.** Suggestions and provider home shelves stay where they were. Undo: add the shelves back to `re-discover`.
171. **`re-row-group` and `re-row` are the shared grouped-row primitives** (glass panel, 52px rows, hairline between). System uses them; Settings reuses them. Undo: style each page's rows by hand.
172. **Search is a full-screen pushed page; an album opened from a result goes over it and Back returns to the results.** The Search button sets a flag, not a tab, so the tab underneath stays. The HA panel still has its Search tab. Undo: make Search a tab again.
173. **Search keeps its last query when closed and reopened.** The model lives in `app-root`. Undo: discard the model on close.
174. **Settings groups follow the spec's order: Appearance, Home, Location, Play history, Queue, Party, Phones, Automations, About.** The old order (Automations first) was an accident of history. Undo: reorder the render calls in `re-settings`.
175. **Edit Home opens Settings scrolled to the Home group.** It sits last on Home, and is hidden in the HA card (no Settings there) and for people who cannot edit. Undo: remove the row and the `edit-home` handler.
176. **The swipe pickers are built in Settings › Queue.** The earlier premise that they live in the queue sheet was wrong: nothing called `saveSwipeSettings`. The queue sheet re-reads them each time it opens. Undo: move the two rows into the queue sheet.
177. **Automations, Party and Phones stay in Settings as one-row groups, as well as in System.** Both entry points work. Undo: delete the three groups.
178. **The Location hint ("Not set. ...") and error text sit under the Location group,** not inside it, so the panel keeps only rows. Undo: put them in a row.
179. **The Settings sheet scrolls and its header is sticky,** so nine groups fit a phone in landscape and Close stays reachable. Undo: drop `overflow-y` and `position: sticky` from `.panel` and `.head`.
180. **The player's "…" menu has Crossfade, Sleep timer, EQ and Add to playlist, and a row only shows when the API can serve it** (EQ needs a speaker with EQ; Add to playlist needs a queue track). TV Autoplay, Switch to TV, Radio from this track and View artist are hidden, not greyed out, because a disabled row invites a tap that can never work. Backlog entries name what each needs. Undo: show the rows and add the missing API.
181. **View album is hidden.** The API can open an album, but `Track` carries only the album title, no id or ref, so nothing can build the link; a menu item that can never appear would be dead code. A backlog entry names the server change (an album id on `Track`). Undo: add the id, then one menu item and one event.
182. **EQ moves out of the volume panel into the menu's EQ sheet.** EQ then has one home, and the only user of `re-volume-panel` is the player. Undo: restore the `<details>` in `volume-panel.ts` and drop `re-eq-sheet`.
183. **Menu rows close the menu when chosen, Crossfade included** (it toggles, then closes). One rule for every row; the new state shows next time it opens. Undo: keep the menu open on toggle.
184. **The "…" button shows whenever there is a group,** because Crossfade and Sleep timer always apply; before it showed only for queue tracks. Add to playlist stays limited to queue tracks inside the menu. Undo: gate the button on a queue position again.
185. **On wide at 1280px or more, a third column shows Favourites or Radio (per device, `roomencore.appearance.side`), measured by `watchLayout` and hidden when empty**, so the spare width holds one-tap music. Undo: drop `spare` from `watchLayout` and the `.pane.spare` section.
186. **The 1280px check lives in `device-layout.ts` beside `deviceLayout`, reported by the same watcher, not a CSS `@media`**: decision 128 measures the app, not the window, and a JS flag lets the column be skipped (and its list not fetched) when hidden. Undo: use a media query and always fetch.
187. **The column is on every tab at wide, not only Home**, because it is the shell's spare slot. Undo: draw it only when the tab is Home.
188. **Rows are `re-media-row` (art, title, swipe and "…" for queueable items), not a new row type**; stations get the play-only menu the "…" handler already gives them. Undo: write a dedicated row.
189. **The Side column row shows only while the layout is wide**, so phones never see a setting with no effect. Undo: show it on every layout.
190. **The choice travels in its own `side-change` event, not `appearance-change`**, whose handler reads `detail.background`. Undo: merge both into one event with the whole `Appearance` as detail.
191. **On split with two side-by-side viewport segments, the panes and the bar follow the hinge (CSS `env(viewport-segment-*)` only)**, so nothing sits under the fold. Undo: remove `hingeStyles` from `re-app`.
192. **CSS only, no `window.viewport.segments` JS**, because the `env()` values follow folding without a listener and unsupported browsers simply never match the media query. Undo: read the segments in `device-layout.ts` and set an attribute.
193. **The split columns come from the segment widths, not `5fr / 7fr`**, so on a hinge each pane is one screen. Undo: delete the `.panes` rule in `hinge-styles.ts`.
194. **Stacked segments (Duo held sideways) and pushed pages or sheets crossing the hinge are later work**, noted in the guide and the roadmap, to keep this PR to the main columns. Undo: add rules for `vertical-viewport-segments: 2` and the `.push` and sheet surfaces.
195. **While a sheet or pushed page (Search included) is open, the standalone app locks the document's scroll (`html[data-re-lock]`); the HA panel keeps the `roomencore-sheet` event**, because the standalone app never locked the document's scroll, so wheel or touch on a sheet, scrim or the dock over a pushed page that had nothing of its own to scroll moved the page behind it (the fixed backdrop only looked like it moved). The sheet-panel scroll fallback (`:where(.sheet) .panel`) also applies in the embedded HA panel, where the page isn't locked. Undo: remove `scroll-lock.ts` and its call in `updated()`.
