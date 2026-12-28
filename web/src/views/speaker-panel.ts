import { css, html, nothing } from "lit";
import type { Group, HouseholdState, Speaker } from "@roomencore/client";
import type { Actions } from "../actions";
import { type GroupRequest, groupRequest } from "../grouping";
import { icon } from "../icons";
import { shownTrack } from "./bits";
import "./volume";

/** The speaker rows' look. `--spk-bg` is a row's background, for places that aren't the dark House dashboard. */
export const speakerPanelStyles = css`
  h3 { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 var(--s3);
    font: 600 17px/1.2 var(--font); letter-spacing: -.01em; }
  h3 span { font-size: 13px; font-weight: 600; color: var(--fg-2); }
  .spk { position: relative; height: 58px; border-radius: 14px; background: var(--spk-bg, rgb(255 255 255 / .06)); margin-bottom: var(--s2);
    overflow: hidden; display: flex; align-items: center; gap: 10px; padding: 0 var(--s3) 0 var(--s2); }
  .spk { --fill: var(--spk-fill, rgb(255 255 255 / .16)); }
  .spk[data-in] { --fill: rgb(201 141 107 / .34); }
  .spk[data-off] { opacity: .5; }
  .spk re-volume { position: absolute; inset: 0; z-index: 0; border-radius: inherit; }
  .spk re-volume[disabled] { opacity: 1; }
  .spk .lk { position: relative; z-index: 1; width: 44px; height: 44px; border-radius: 50%; --icon: 18px; }
  .spk .lk i { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: rgb(0 0 0 / .25); }
  .spk .lk[aria-pressed=true] i { background: var(--fg); color: var(--bg); }
  .spk .who { position: relative; z-index: 1; flex: 1 1 0; pointer-events: none; min-width: 0; display: flex; gap: var(--s2); align-items: baseline; }
  .spk .who b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* The status gets what the name leaves, so a long song never hides the speaker's name. */
  .spk .who small { flex: 1 1 0; min-width: 0; font-size: 13px; color: var(--fg-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .spk .v { position: relative; z-index: 1; pointer-events: none; margin-left: auto; font: 200 24px/1 var(--font-display); }
  .all { display: flex; align-items: center; gap: var(--s3); font-size: 13px; color: var(--fg-2); margin-top: var(--s1); }
  .all re-volume { flex: 1; height: 44px; border-radius: 22px; background: var(--track); --fill: var(--fg-2); }
`;

export const sortedSpeakers = (s: HouseholdState) => Object.values(s.speakers).sort((a, b) => a.name.localeCompare(b.name));

/** Every speaker with its volume as the row's fill and a link button to join or leave `g`, then `g`'s volume
 *  when it is grouped. `onRegroup` hears a change before it is sent. */
export function speakerPanel(s: HouseholdState, g: Group | null, actions: Actions | null, onRegroup?: (req: GroupRequest) => void) {
  const speakers = sortedSpeakers(s);
  const playing = speakers.filter((r) => s.groups[r.group_id]?.playback === "playing").length;
  /** The same request the group sheet sends for that tick. */
  const toggle = (r: Speaker) => {
    if (!g) return;
    const ticked = g.member_ids.includes(r.id) ? g.member_ids.filter((id) => id !== r.id) : [...g.member_ids, r.id];
    const req = groupRequest(g, ticked, s);
    if (!req) return;
    onRegroup?.(req);
    actions?.regroup(req);
  };
  const row = (r: Speaker) => {
    const own = s.groups[r.group_id];
    const inShown = !!g && g.member_ids.includes(r.id);
    const status = !r.available ? "Offline" : own && own.id !== g?.id && own.playback === "playing" ? (shownTrack(own, own.track)?.title ?? "Playing") : "";
    return html`<div class="spk" ?data-in=${inShown} ?data-off=${!r.available}>
      <re-volume .value=${r.volume} label="Volume for ${r.name}" ?disabled=${!r.available}
        @volume=${(e: CustomEvent<number>) => actions?.setSpeakerVolume(r.id, e.detail)}></re-volume>
      ${g ? html`<button class="lk" aria-pressed=${inShown ? "true" : "false"} ?disabled=${!r.available || (inShown && g.member_ids.length === 1)}
        aria-label="${inShown ? "Remove" : "Add"} ${r.name} ${inShown ? "from" : "to"} ${g.name}"
        @click=${() => toggle(r)}><i>${icon("link")}</i></button>` : nothing}
      <span class="who"><b>${r.name}</b>${status ? html`<small>${status}</small>` : nothing}</span>
      <span class="v num" aria-hidden="true">${r.volume}</span>
    </div>`;
  };
  return html`<h3>Speakers <span>${playing} of ${speakers.length} playing</span></h3>
    ${speakers.map(row)}
    ${g && g.member_ids.length > 1 ? html`<div class="all">All
      <re-volume .value=${g.volume} label="Volume for ${g.name}"
        @volume=${(e: CustomEvent<number>) => actions?.setGroupVolume(g.id, e.detail)}></re-volume>
      <span class="num">${g.volume}</span></div>` : nothing}`;
}
