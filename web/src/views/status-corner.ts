import { html, nothing, type TemplateResult } from "lit";
import { icon } from "../icons";

export type Conn = "online" | "reconnecting" | "offline";

/** `offline` is the app's delayed "socket is down" flag; the browser's own state tells reconnecting from offline. */
export function connState(offline: boolean, online = navigator.onLine): Conn {
  if (!offline) return "online";
  return online ? "reconnecting" : "offline";
}

/** The speaker pill, with a small connection state beside it while the link is down. */
export function statusCorner(name: string | undefined, conn: Conn, onSpeakers: () => void): TemplateResult {
  return html`<span class="corner">
    <button class="pill glass" aria-label="Choose speaker: ${name ?? "none"}" @click=${onSpeakers}>
      ${icon("speaker")}<span>${name ?? "No speakers"}</span>${icon("chevronDown")}</button>
    ${conn === "online" ? nothing : html`<span class="conn" role="status"><i class="dot"></i>${conn === "offline" ? "Offline" : "Reconnecting"}</span>`}
  </span>`;
}
