# 8.5b Presence blueprint — design

Roadmap item 8, slice 8.5b. Decisions 108–110.

## What
A Home Assistant automation blueprint, **RoomEncore: away mode from presence**. When nobody is home
it turns RoomEncore's away mode on (and optionally runs a "leaving" automation). When someone comes
home it turns away mode off (and optionally runs an "arriving" automation). Presence stays in HA;
the server learns nothing new. No server, web or integration code changes.

## Blueprint
File: `blueprints/automation/roomencore/presence_away_mode.yaml` (repo root, so the HA
"Import blueprint" link can point at its raw GitHub URL).

Inputs:
- `home_zone` — entity, domain `zone`, default `zone.home`. Its state is the number of people in it.
- `leave_delay` — duration, default 10 minutes. Nobody home for this long counts as away.
- `away_switch` — entity, integration `roomencore`, domain `switch`, default
  `switch.roomencore_away_mode`.
- `leave_automation` — optional entity, integration `roomencore`, domain `button` (a
  `button.roomencore_run_*`), default empty.
- `arrive_automation` — same, for arrival.

Triggers (no templates in triggers):
- `leave`: `numeric_state` of `home_zone` below 1 for `leave_delay`.
- `arrive`: `numeric_state` of `home_zone` above 0.
- `leave` (second trigger, same id): Home Assistant started. The `for` timer is lost on restart.

Both branches are gated on current state so they are idempotent: leave needs the zone below 1 and
the away switch off; arrive needs the away switch on. A short absence that never turned away mode
on does not run the welcome automation. The blueprint requires HA 2024.10.0
(`homeassistant: min_version`). Both `roomencore.run_automation` steps use `continue_on_error`, so a
failed run never stops the switch from changing.

Actions (`mode: restart`, `choose` on trigger id):
- leave: if `leave_automation` is set, `roomencore.run_automation` on it; then `switch.turn_on`
  `away_switch`. The run comes first, though manual runs ignore away mode anyway (8.3).
- arrive: `switch.turn_off` `away_switch`; then, if `arrive_automation` is set,
  `roomencore.run_automation` on it.
- "Is set" is a template condition on a variable copied from the input (`{{ x != '' }}`).

## Docs
`docs/integration.md` gains a **Blueprints** section: what it does, the import link
(`https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=<raw url>`), manual install
(copy to `config/blueprints/automation/roomencore/`), and a recipe: make a "Leaving" automation
(stop all / ungroup) and a "Welcome home" automation in RoomEncore, then point the blueprint at
their run buttons.

## Tests (integration-tests)
Copy the blueprint into the test HA config dir, set up `automation` with `use_blueprint`, and drive
`zone.home`'s state: 1 → 0 (advance time past the delay) turns the away switch on and posts
`/automations/{id}/run` to the fake server; 0 → 1 turns it off and runs the arrive automation;
no optional automations set → only the switch changes. 0 → 0 for less than the delay does nothing.

## Out of scope / known gaps
- Guests aren't `person` entities, so a house with only guests counts as empty.
- One zone only; people tracked outside `person` entities are ignored.
- A restart while nobody is home loses the delay timer. The start trigger turns away mode on at
  startup (no delay). An automation reload loses the timer too and does not re-check.
