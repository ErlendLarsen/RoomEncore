import { describe, expect, it } from "vitest";
import "../src/views/mini-player";
import type { MiniPlayer } from "../src/views/mini-player";
import { group } from "./fixtures";

describe("<re-mini-player>", () => {
  it("labels the button by what it will do", async () => {
    const el = document.createElement("re-mini-player") as MiniPlayer;
    el.group = group({ playback: "playing" });
    document.body.append(el);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-play]")!.getAttribute("aria-label")).toBe("Pause");
    el.group = group({ playback: "paused" });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-play]")!.getAttribute("aria-label")).toBe("Play");
  });
});
