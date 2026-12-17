/** Automations and app settings, as the server's /automations and /settings routes return them. */

export type FieldKind = "speaker" | "speakers" | "scene" | "playlist" | "time" | "weekdays" | "number"
  | "enum" | "text" | "automation" | "source" | "bool";

export interface CatalogField {
  name: string; kind: FieldKind; required: boolean; label: string;
  options?: string[]; min?: number; max?: number;
}
export interface CatalogType { type: string; label: string; fields: CatalogField[]; needs_location: boolean }
export interface Catalog { triggers: CatalogType[]; conditions: CatalogType[]; actions: CatalogType[] }

/** One trigger, condition or action: `type` plus that type's fields. */
export type Step = { type: string } & Record<string, unknown>;

export interface AutomationDraft {
  name: string; triggers: Step[]; conditions: Step[]; actions: Step[]; cooldown_s?: number;
}
export interface Run { at: number; trigger: string; ok: boolean; error: string | null; skipped?: string | null }
export interface Automation extends AutomationDraft {
  id: string; enabled: boolean; last_run?: Run | null;
}

export interface Location { lat: number; lon: number; tz: string; source: "manual" | "device" | "ha" }
export interface AppSettings { location: Location | null; country: string | null; history_enabled: boolean; tidy_queue?: boolean; away_mode: boolean;
  /** Base address for the party join link (e.g. https://music.example.com); null uses the address the app was opened on. */
  public_url: string | null }

export type AutomationMessage =
  | { type: "automations_changed" }
  | { type: "settings_changed" }
  | { type: "automation_ran"; id: string; name: string; ok: boolean; error: string | null; trigger: string };

/** What POST /automations/test and /automations/{id}/test return after a real test run. */
export interface TestResult {
  done: boolean; ok: boolean | null; error: string | null;
  conditions: { type: string; label: string; met: boolean }[]; would_run: boolean;
}
