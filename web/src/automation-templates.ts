import type { AutomationDraft, Speaker, Scene } from "@roomencore/client";

export interface Template {
  id: string; name: string; blurb: string;
  build(ctx: { speakers: Speaker[]; scenes: Scene[] }): AutomationDraft;
}

const WEEK = [0, 1, 2, 3, 4];
const ALL = [0, 1, 2, 3, 4, 5, 6];

/** One tap starts a new automation; speakers/scene default to the first ones, music is left for the user. */
export const TEMPLATES: Template[] = [
  { id: "wake-up", name: "Wake up", blurb: "Music at 07:00 on weekdays, quietly.",
    build: ({ speakers }) => {
      const r = speakers[0]?.id;
      return { name: "Wake up", conditions: [],
        triggers: [{ type: "time", at: "07:00", weekdays: [...WEEK] }],
        actions: [{ type: "set_volume", speakers: r ? [r] : [], volume: 20 },
          { type: "play_source", speakers: r ? [r] : [], source: null }] };
    } },
  { id: "sunset-music", name: "Sunset music", blurb: "Start a scene when the sun sets.",
    build: ({ scenes }) => ({ name: "Sunset music", conditions: [],
      triggers: [{ type: "sun", event: "sunset" }],
      actions: [{ type: "play_scene", scene_id: scenes[0]?.id ?? "" }] }) },
  { id: "tv-on", name: "TV on, ungroup", blurb: "Split the speakers when the TV starts.",
    build: ({ speakers }) => ({ name: "TV on, ungroup", conditions: [],
      triggers: [{ type: "source", speaker: speakers[0]?.id ?? "", kind: "tv" }],
      actions: [{ type: "ungroup", speakers: [] }] }) },
  { id: "tv-off", name: "TV off, regroup", blurb: "Restore the grouping when the TV stops.",
    build: ({ speakers }) => ({ name: "TV off, regroup", conditions: [],
      triggers: [{ type: "playback", speaker: speakers[0]?.id ?? "", state: "stopped", for_min: 1 }],
      actions: [{ type: "restore_grouping" }] }) },
  { id: "quiet-hours", name: "Quiet hours", blurb: "Turn it down if it gets loud at night.",
    build: ({ speakers }) => {
      const r = speakers[0]?.id ?? "";
      return { name: "Quiet hours",
        triggers: [{ type: "volume_above", speaker: r, level: 40 }],
        conditions: [{ type: "time_window", from: "22:00", to: "07:00" }],
        actions: [{ type: "set_volume", speakers: r ? [r] : [], volume: 25 }] };
    } },
  { id: "bedtime", name: "Bedtime", blurb: "Pause everything at 23:00.",
    build: () => ({ name: "Bedtime", conditions: [],
      triggers: [{ type: "time", at: "23:00", weekdays: [...ALL] }],
      actions: [{ type: "pause", speakers: [] }] }) },
];
