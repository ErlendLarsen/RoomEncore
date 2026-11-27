# Automations

An automation runs when something happens (a time, sunset, a TV turning on) and does something (play a scene, set a volume, ungroup speakers). You will make one from a template, test it, and read its log.

An automation has triggers (any one starts it), conditions (all must hold) and actions (run in order). The full list of types and fields is in the [API reference](../api.md#automations).

## Make one

1. Open Settings (the gear), then **Automations**.
2. Tap **New**. Pick a template, or **Blank** to start from scratch.
3. Name it. Add triggers, conditions and actions with the pickers; each step has its own fields.
4. Tap **Save**.

Templates: **Wake up** (weekdays 07:00, quiet), **Sunset music**, **TV on, ungroup**, **TV off, regroup**, **Quiet hours** and **Bedtime** (pause at 23:00). A template fills on the first speaker or scene; change them to yours.

Sunrise and sunset triggers need a location. The editor says "Needs a location. Set it in Settings." With the Home Assistant integration the location is sent from Home Assistant automatically.

## Test and duplicate

In the editor, **Test now** runs the real actions now, so expect sound. Nothing is logged. It also reports whether the conditions are met right now. **Duplicate** saves a copy that is switched off. Routes: [test a draft](../api.md#post-apiv1automationstest), [test a saved one](../api.md#post-apiv1automationsaidtest), [duplicate](../api.md#post-apiv1automationsaidduplicate).

In the list, the switch turns an automation on or off and the play button runs it now. A run by hand ignores `enabled`, away mode, cooldown and conditions.

## The run log and skip reasons

Open an automation: **Recent runs** lists when it ran, what started it and how it went. A trigger can also be skipped, and the log says why:

| Reason | Meaning |
| --- | --- |
| `away mode` | Away mode is on. |
| `cooldown, 42 s left` | It ran too recently (the default cooldown is 60 seconds). |
| `condition not met: <label>` | A condition did not hold. |

A run that finishes but skipped unavailable speakers is still `ok`, and names the speakers. Full detail: [run log](../api.md#get-apiv1automationsaidruns) and [how a trigger starts a run](../api.md#automations).

## Away mode

Away mode pauses all automations while you are out. Turn it on with the **Away mode** switch at the top of the Automations sheet. The sheet then shows "Away - automations paused". Run now still works.

In Home Assistant the same switch is `switch.roomencore_away_mode`, so any HA automation can flip it. See [entities](../integration.md#switchroomencore_automation-and-buttonroomencore_run_automation) for the per-automation switch and run button, and the [API route](../api.md#put-apiv1settingsaway).

## Presence blueprint

The blueprint "RoomEncore: away mode from presence" turns away mode on when nobody has been home for a while, and off when someone returns. It can also run a "leaving" and an "arriving" automation.

1. In the web app, make the automations you want, for example one that ungroups and pauses, and one that plays a scene.
2. In Home Assistant, import the blueprint with the badge in the [integration reference](../integration.md#blueprints), or copy `blueprints/automation/roomencore/presence_away_mode.yaml` to `config/blueprints/automation/roomencore/` and reload automations.
3. Create an automation from it. Choose the zone (default `zone.home`), the leave delay (default 10 minutes), and optionally the two `button.roomencore_run_*` buttons.

The input table and known gaps (guests, one zone, restarts) are in the integration reference.

## TV: ungroup and restore

Grouped speakers are a problem when the TV starts in one of them. Use two automations:

1. Trigger **source**: the TV speaker switches to `tv`. Action: **ungroup** (leave speakers empty to take every group member out).
2. Trigger **playback**: the speaker is stopped for 1 minute. Action: **restore grouping**.

`restore_grouping` puts back the groups the most recent `ungroup` action broke up. The server remembers only that one grouping, not one per run. The templates **TV on, ungroup** and **TV off, regroup** build exactly this.

## Troubleshooting

- **Nothing fires.** Check the automation is switched on, away mode is off and the cooldown has passed. The run log shows skips.
- **A sun trigger never fires.** Set a location.
- **A run's error lists "skipped unavailable speakers".** Those speakers were offline; the rest ran.
- **A `run_automation` step fails.** It cannot run itself, even through another, and nests at most 3 deep.
