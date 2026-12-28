import { afterEach, describe, expect, it } from "vitest";
import { parts, retryFocus } from "../src/shared";
import { SettingsPanel } from "../src/views/settings-panel";
import { AutomationsView } from "../src/views/automations-view";
import { AutomationEditor } from "../src/views/automation-editor";
import { SceneEditor } from "../src/views/scene-editor";
import { PlaylistSheet } from "../src/views/playlist-sheet";
import { SpeakerSwitcher } from "../src/views/speaker-switcher";
import { partyStyles } from "../src/views/party-styles";

afterEach(() => document.body.replaceChildren());

const css = (s: unknown): string => Array.isArray(s) ? s.map(css).join("") : (s as { cssText: string }).cssText;

/** The HA panel is shorter than the screen and clips, so a sheet sized by the screen loses its title and Close. */
describe("sheet heights follow the panel (--card-h)", () => {
  it.each([["shared", parts], ["settings", SettingsPanel.styles], ["automations", AutomationsView.styles],
    ["automation editor", AutomationEditor.styles], ["scene editor", SceneEditor.styles], ["playlist", PlaylistSheet.styles],
    ["speakers", SpeakerSwitcher.styles], ["party", partyStyles]])("%s", (_name, styles) => {
    const heights = css(styles).match(/max-height:[^;]*dvh[^;]*;/g) ?? [];
    expect(heights.length).toBeGreaterThan(0);
    for (const h of heights) expect(h).toContain("var(--card-h, 100dvh)");
  });
});

it("Try again leaves focus on the sheet's first control, not on the body", () => {
  document.body.innerHTML = '<div class="panel"><button id="close">Close</button><button id="retry">Try again</button></div>';
  const retry = document.querySelector<HTMLButtonElement>("#retry")!;
  retry.focus();
  retryFocus({ currentTarget: retry } as unknown as Event);
  expect(document.activeElement?.id).toBe("close");
});
