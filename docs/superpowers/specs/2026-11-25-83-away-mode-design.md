# 8.3 Away mode — design

Roadmap item 8, slice 8.3. Decisions 99–101.

## What
One server setting, **away mode**, pauses every automation trigger. While it is on, a trigger that
would have fired is logged as a skip with the reason `away mode` (slice 8.1 run log). Turning it off
resumes normal behaviour; nothing is replayed.

## Server
- `SettingsStore.away_mode() -> bool` (default `False`) and `set_away_mode(bool)`, stored under
  the `away_mode` key like `history_enabled`.
- `GET /api/v1/settings` gains `"away_mode": bool`.
- `PUT /api/v1/settings/away` with `{"enabled": bool}` (StrictBool) saves it, emits
  `settings_changed` and returns the settings JSON (like `PUT /settings/history`).
- `Engine._fire`: after the loop guard and **before** cooldown, if `self.settings.away_mode()` then
  `return self._skip(a, trigger, "away mode")`. The loop guard stays unlogged (decision 90).
  Cooldown is not consumed by an away skip.
- Manual runs (`run`, `run_background`, HA `run_automation`, Shortcuts) and test runs ignore away
  mode, like they ignore enabled, cooldown and conditions. The presence blueprint (8.5b) relies on
  this.
- Disabled automations are not checked, so they never log away skips.
- Playback `for_min` holds keep tracking; when one matures during away mode it logs a skip.

## Web app
- The automations list (`re-automations`) shows an **Away mode** switch at the top, with the hint
  "Pauses all automations. Run now still works." When on, the list header reads "Away — automations
  paused". It reads `GET /settings` on refresh and calls `PUT /settings/away`; the app refreshes it on
  `settings_changed` too.
- `packages/client` gains `setAwayMode(enabled)` and `away_mode` on the settings type.

## Home Assistant
- `switch.roomencore_away_mode` (unique id `<entry_id>_away_mode`, name "Away mode", icon
  `mdi:home-export-outline`). On = away. State comes from `GET /settings` at setup, on
  `settings_changed` and on reconnect (`status: open`); turning it on/off calls `PUT /settings/away`.
  Unavailable while disconnected.
- Panel policy: `PUT /settings/away` is **not** admin, like `PUT /automations/{id}/enabled`.

## Out of scope / known gaps
- An automation whose id slugifies to `away_mode` would collide with the away switch's entity id in
  HA; the automation's switch then gets HA's usual registry suffix or fails to add. Rare; not handled.
- No schedule for away mode; HA automations can flip the switch.
- In the web app the away switch follows `canEdit`, like each automation's enabled switch, so in the
  HA panel non-admins see it disabled even though the policy allows them (decision 101). HA's own
  switch entity works for everyone.
- Two quick web toggles can briefly show the older state if a slow `settings_changed` refresh lands
  after the second reply; it settles on the next `settings_changed`.
- A playlist trigger that starts while away is marked as seen, so it doesn't fire later when away
  mode is turned off.
