import type { Automation, CatalogField, CatalogType, Speaker, Scene, Step } from "@roomencore/client";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const SOURCE_NAMES: Record<string, string> = { tv: "TV", line_in: "line-in", radio: "radio", service: "a music service" };

/** A field's starting value, or undefined to leave it out. */
export function fieldDefault(f: CatalogField): unknown {
  switch (f.kind) {
    case "speakers": case "weekdays": return [];
    case "time": return "07:00";
    case "number": return f.min !== undefined && f.min > 0 ? f.min : 0;
    case "enum": return f.options?.[0] ?? "";
    case "bool": return false;
    case "source": return null;
    default: return "";
  }
}

/** A new step of `type` with every required field filled. */
export function defaultConfig(type: string, types: CatalogType[]): Step {
  const spec = types.find((t) => t.type === type);
  const step: Step = { type };
  for (const f of spec?.fields ?? []) if (f.required) step[f.name] = fieldDefault(f);
  return step;
}

export function days(list: number[]): string {
  const s = [...list].sort().join();
  if (!s) return "";
  if (s === "0,1,2,3,4") return "Mon–Fri";
  if (s === "5,6") return "weekends";
  if (s === "0,1,2,3,4,5,6") return "every day";
  return list.map((d) => DAY[d]).join(", ");
}

type Names = { speaker: (id: unknown) => string; scene: (id: unknown) => string };

function speakers(n: Names, ids: unknown): string {
  if (!Array.isArray(ids) || !ids.length) return "everywhere";
  return ids.length > 2 ? `${ids.length} speakers` : ids.map(n.speaker).join(" + ");
}

function trigger(s: Step, n: Names): string {
  switch (s.type) {
    case "time": return [s.at, days((s.weekdays as number[]) ?? [])].filter(Boolean).join(" ");
    case "sun": {
      const off = Number(s.offset_min ?? 0);
      return (off ? `${Math.abs(off)} min ${off < 0 ? "before" : "after"} ` : "") + String(s.event);
    }
    case "playback": return `${n.speaker(s.speaker)} ${s.state === "stopped" ? "stops" : "starts"}${s.for_min ? ` for ${s.for_min} min` : ""}`;
    case "volume_above": return `${n.speaker(s.speaker)} above ${s.level}`;
    case "source": return `${n.speaker(s.speaker)} switches to ${SOURCE_NAMES[String(s.kind)] ?? s.kind}`;
    case "track": return `${s.field} matches “${s.match}”`;
    case "playlist": return `playlist ${s.playlist_title ?? s.playlist_id} starts`;
    case "manual": return "run by hand";
    default: return s.type;
  }
}

function action(s: Step, n: Names): string {
  switch (s.type) {
    case "play_scene": return `play ${n.scene(s.scene_id)}`;
    case "play_source": return `play ${(s.source as { title?: string } | null)?.title ?? "music"} in ${speakers(n, s.speakers)}`;
    case "pause": return Array.isArray(s.speakers) && s.speakers.length ? `pause ${speakers(n, s.speakers)}` : "pause";
    case "set_volume": return s.volume != null ? `${speakers(n, s.speakers)} volume ${s.volume}`
      : `${speakers(n, s.speakers)} volume ${Number(s.delta) >= 0 ? "+" : ""}${s.delta}`;
    case "mute": return `${s.muted ? "mute" : "unmute"} ${speakers(n, s.speakers)}`;
    case "group": return `group with ${n.speaker(s.coordinator)}`;
    case "ungroup": return Array.isArray(s.speakers) && s.speakers.length ? `ungroup ${speakers(n, s.speakers)}` : "ungroup all";
    case "restore_grouping": return "restore grouping";
    case "wait": return `wait ${s.seconds}s`;
    case "run_automation": return "run another automation";
    default: return s.type;
  }
}

/** One line: "07:00 Mon–Fri → play Morning". */
export function summary(a: Pick<Automation, "triggers" | "actions">, speakerList: Speaker[], scenes: Scene[]): string {
  const n: Names = {
    speaker: (id) => speakerList.find((r) => r.id === id)?.name ?? "a missing speaker",
    scene: (id) => scenes.find((s) => s.id === id)?.name ?? "a missing scene",
  };
  return `${a.triggers.map((t) => trigger(t, n)).join(", or ")} → ${a.actions.map((x) => action(x, n)).join(", ")}`;
}
