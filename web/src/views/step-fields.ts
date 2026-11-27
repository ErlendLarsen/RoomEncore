import { html, nothing } from "lit";
import type { Automation, CatalogField, MediaItem, Speaker, Scene, Step } from "@roomencore/client";
import { SOURCE_NAMES } from "../automation-form";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** What the dropdowns pick from. */
export interface Choices { speakers: Speaker[]; scenes: Scene[]; media: MediaItem[]; playlists: MediaItem[]; automations: Automation[] }
type Set = (patch: Record<string, unknown>) => void;

const val = (e: Event) => (e.target as HTMLInputElement).value;
const label = (o: string) => SOURCE_NAMES[o] ?? o.replaceAll("_", " ");

function pick(f: CatalogField, current: unknown, items: { id: string; name: string }[], set: Set) {
  const missing = current && !items.some((i) => i.id === current);
  return html`<select name=${f.name} aria-label=${f.label} @change=${(e: Event) => set({ [f.name]: val(e) || undefined })}>
    <option value="" ?selected=${!current}>${f.required ? "Choose…" : "Any"}</option>
    ${missing ? html`<option value=${String(current)} selected>Missing</option>` : nothing}
    ${items.map((i) => html`<option value=${i.id} ?selected=${i.id === current}>${i.name}</option>`)}
  </select>`;
}

function speakerList(f: CatalogField, current: unknown, speakers: Speaker[], set: Set) {
  const on = new Set(Array.isArray(current) ? (current as string[]) : []);
  const flip = (id: string, yes: boolean) => {
    const next = speakers.map((r) => r.id).filter((r) => (r === id ? yes : on.has(r)));
    set({ [f.name]: next.length || f.required ? next : undefined });
  };
  return html`<div class="chips">${speakers.map((r) => html`<label class="chip" data-speaker=${r.id}>
    <input type="checkbox" .checked=${on.has(r.id)} @change=${(e: Event) => flip(r.id, (e.target as HTMLInputElement).checked)} />
    ${r.name}</label>`)}</div>`;
}

function weekdays(f: CatalogField, current: unknown, set: Set) {
  const on = new Set(Array.isArray(current) ? (current as number[]) : []);
  const flip = (d: number) => {
    const next = DAY.map((_, i) => i).filter((i) => (i === d ? !on.has(i) : on.has(i)));
    set({ [f.name]: next.length ? next : undefined });
  };
  return html`<div class="chips">${DAY.map((d, i) => html`<button class="day" aria-pressed=${on.has(i) ? "true" : "false"}
    @click=${() => flip(i)}>${d}</button>`)}</div>`;
}

function media(f: CatalogField, current: unknown, items: MediaItem[], set: Set, toPatch: (m: MediaItem | undefined) => Record<string, unknown>) {
  const cur = current as { uri?: string; id?: string } | string | null | undefined;
  const key = typeof cur === "string" ? cur : cur?.uri ?? "";
  const match = (m: MediaItem) => m.uri === key || m.id === key;
  return html`<select name=${f.name} aria-label=${f.label}
      @change=${(e: Event) => set(toPatch(items.find((m) => m.uri === val(e))))}>
    <option value="" ?selected=${!key}>${f.required ? "Choose…" : "Any"}</option>
    ${key && !items.some(match) ? html`<option selected>${(cur as { title?: string })?.title ?? "Saved choice"}</option>` : nothing}
    ${items.map((m) => html`<option value=${m.uri} ?selected=${match(m)}>${m.title}</option>`)}
  </select>`;
}

/** The input for one catalog field of `step`; `set` merges a patch into the step. */
export function fieldInput(f: CatalogField, step: Step, c: Choices, set: Set) {
  const v = step[f.name];
  switch (f.kind) {
    case "speaker": return pick(f, v, c.speakers, set);
    case "speakers": return speakerList(f, v, c.speakers, set);
    case "scene": return pick(f, v, c.scenes, set);
    case "automation": return pick(f, v, c.automations, set);
    case "weekdays": return weekdays(f, v, set);
    case "time": return html`<input type="time" name=${f.name} aria-label=${f.label} .value=${String(v ?? "")}
      @change=${(e: Event) => set({ [f.name]: val(e) || undefined })} />`;
    case "number": return html`<input type="number" inputmode="numeric" name=${f.name} aria-label=${f.label}
      min=${f.min ?? nothing} max=${f.max ?? nothing} .value=${v == null ? "" : String(v)}
      @input=${(e: Event) => set({ [f.name]: val(e) === "" ? undefined : Number(val(e)) })} />`;
    case "text": return html`<input type="text" name=${f.name} aria-label=${f.label} autocomplete="off" .value=${String(v ?? "")}
      @input=${(e: Event) => set({ [f.name]: val(e) || undefined })} />`;
    case "enum": return html`<select name=${f.name} aria-label=${f.label} @change=${(e: Event) => set({ [f.name]: val(e) || undefined })}>
      ${f.required ? nothing : html`<option value="" ?selected=${v == null}>Any</option>`}
      ${(f.options ?? []).map((o) => html`<option value=${o} ?selected=${o === v}>${label(o)}</option>`)}</select>`;
    case "bool": return html`<input type="checkbox" class="switch" name=${f.name} aria-label=${f.label} .checked=${!!v}
      @change=${(e: Event) => set({ [f.name]: (e.target as HTMLInputElement).checked })} />`;
    case "source": return media(f, v, c.media, set, (m) => ({ [f.name]: m ?? null }));
    case "playlist": return media(f, v, c.playlists, set,
      (m) => ({ [f.name]: m?.id, playlist_title: m?.title }));
    default: return nothing;
  }
}
