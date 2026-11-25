# 8.4 Ungroup when the TV turns on — design

Roadmap item 8, slice 8.4. Decisions 102–104.

## Goal

A "TV on" automation (trigger: `source` → TV) can split the house out of its groups so the TV
room plays on its own, and a "TV off" automation can put the groups back the way they were.

## Changes

1. **Ungroup all rooms.** The `ungroup` action's `rooms` field becomes optional, labelled
   "Rooms (empty = all)", like `pause`. Missing or empty means every room in a group of two or
   more. "All" unjoins only the members, never a coordinator: on Sonos a coordinator that leaves
   hands its music and queue to another room. Existing automations (with rooms) behave as before.
2. **Ungroup saves the grouping it breaks.** Before splitting, `ungroup` records each group of two
   or more that holds a target room, as `(coordinator, members)`. The record lives on the engine
   (`Engine.saved_grouping`), in memory, one slot for the whole server. It is replaced only when
   the ungroup broke at least one group, so a second "TV on" (nothing grouped) doesn't wipe it.
3. **`restore_grouping` action** ("Restore grouping", no fields). It regroups each saved group
   with the rooms that are still present, using the saved coordinator, or the first present
   member if the coordinator is gone. A group with fewer than two present rooms is skipped. It
   clears the slot afterwards. If a regroup fails, the groups not yet restored stay saved. With nothing saved it does nothing (not an error).
4. **Web summary lines:** `ungroup` with no rooms reads "ungroup all"; `restore_grouping` reads
   "restore grouping". The editor is catalog-driven, so the new action and the optional field
   need no other web or HA change.

## Out of scope / known gaps

- The saved grouping is lost on a server restart (add-on update) between TV on and TV off.
- One slot: two different ungroup automations share it; the later one that breaks a group wins.
- Restore regroups rooms as saved even if the user regrouped by hand in between.
- Two ungroups running at the same time can leave a partial picture in the slot (later wins).
- Restore can pull a saved room out of a group the user made by hand, and that group's music
  moves with it.
- Unticking every room in an existing ungroup step now means "all" (the label says so).
- Manual check at low volume: if the soundbar's own "ungroup on TV" setting is on, Sonos may split
  the TV room first, so the saved grouping would miss it.
- Test runs run actions for real, so testing an ungroup also saves the grouping.

## Tests

Server (`FakeBackend`): ungroup all splits every group; ungroup with rooms still works; saved
grouping recorded and not wiped by a no-op ungroup; restore regroups and clears; restore skips
missing rooms and picks a new coordinator; restore with nothing saved is a no-op; catalog lists
`restore_grouping` and `ungroup.rooms` is optional. Web: the two summary lines.
