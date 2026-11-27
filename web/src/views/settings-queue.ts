import { LitElement, css, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { shared } from "../shared";
import { type QueueAction, type SwipeSettings, loadSwipeSettings, saveSwipeSettings } from "../settings";
import { rowControls } from "./row-group";
import "./row-group";

const LABEL: Record<QueueAction, string> = { play_next: "Play next", remove: "Remove from queue" };

/** Settings › Queue: what a swipe right and a swipe left do to a queue row. Saved on this device. */
@customElement("re-settings-queue")
export class SettingsQueue extends LitElement {
  static styles = [shared, rowControls, css`:host { display: block; }`];

  @state() private current: SwipeSettings = loadSwipeSettings();

  private set(key: keyof SwipeSettings, value: QueueAction) {
    this.current = { ...this.current, [key]: value };
    saveSwipeSettings(this.current);
  }

  private row(label: string, name: string, key: keyof SwipeSettings) {
    return html`<re-row label=${label}><select name=${name} aria-label=${label}
      @change=${(e: Event) => this.set(key, (e.target as HTMLSelectElement).value as QueueAction)}>
      ${(Object.keys(LABEL) as QueueAction[]).map((a) => html`<option value=${a} ?selected=${this.current[key] === a}>${LABEL[a]}</option>`)}
    </select></re-row>`;
  }

  render() {
    return html`<re-row-group heading="Queue" data-group="queue">
      ${this.row("Swipe right", "swipe-right", "swipeRight")}${this.row("Swipe left", "swipe-left", "swipeLeft")}
    </re-row-group>`;
  }
}

declare global { interface HTMLElementTagNameMap { "re-settings-queue": SettingsQueue } }
