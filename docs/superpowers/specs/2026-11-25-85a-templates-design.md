# 8.5a Templates gallery — design

Roadmap item 8, slice 8.5a. Decisions 105–107. Owner said "dive in" on the proposed design.

## Goal

Common automations take one tap to start: pick a template, the editor opens pre-filled as a
**new** automation, adjust rooms/music, save. Shows off away mode (8.3) and ungroup/restore (8.4).

## Approaches

1. **Static templates in the web app (chosen).** A TS list; no server or HA changes; the HA panel
   (same web app) gets it for free.
2. Templates served by the server (`GET /automations/templates`). Would let HA/Shortcuts reuse
   them, but HA has blueprints (8.5b) and nobody else needs them yet. More code, no user gain now.
3. Built-in "example" automations created disabled on first run. Clutters the list; rejected.

## Design

1. **`web/src/automation-templates.ts`**: `TEMPLATES: Template[]`, each
   `{ id, name, blurb, build(ctx: { rooms: Room[]; scenes: Scene[] }): AutomationDraft }`.
   `build` fills single-room fields with the first room, room lists with `[]` where empty means
   "everywhere/all" and `[firstRoom]` where the field is required, and `scene_id` with the first
   scene (or `""`). A `play_source` `source` stays `null`, so the user picks the music; save is
   blocked by the usual validation until then. Templates:
   - **Wake up:** time 07:00 Mon–Fri → play music (rooms `[first]`), volume 20.
   - **Sunset music:** sun sunset → play a scene.
   - **TV on, ungroup:** source (first room) → TV → ungroup all.
   - **TV off, regroup:** playback (first room) stopped for 1 min → restore grouping.
   - **Quiet hours:** volume above 40 (first room), condition between 22:00–07:00 → set volume 25
     in that room.
   - **Bedtime:** 23:00 every day → pause everywhere.
2. **Editor gets a `template` input** (`AutomationDraft | null`). When `automation` is null and
   `template` is set, `reset()` fills name and steps from it instead of the blank default. Save
   creates (never updates). Title stays "New automation".
3. **List view:** the **New** button opens a small chooser inside the sheet: "Blank" plus one row
   per template (name + blurb). Picking fires `edit` with `null` (blank) or a new
   `new-from-template` event carrying the built draft. `app-root` passes it to the editor as
   `template` (cleared on blank/edit).
4. Every template's actions and triggers must exist in the catalog; a web test checks each built
   draft only uses known types and fields.

## Out of scope / gaps

- No server-side templates, no HA template UI (8.5b does HA presence).
- Templates don't know which room is the TV room; they pick the first room and the user changes it.
- Quiet hours uses an overnight `time_window` (22:00–07:00), which wraps past midnight already.

## Tests (web, vitest)

Each template builds a valid draft with rooms/scenes filled; empty house gives `""` ids without
throwing; types/fields exist in a sample catalog; chooser lists Blank + 6; picking a template
fires the event with the draft; editor opened with `template` shows its name/steps and Save calls
`createAutomation`.
