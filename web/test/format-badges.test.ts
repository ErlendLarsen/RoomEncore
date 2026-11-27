import { describe, expect, it } from "vitest";
import type { AudioFormat, Group } from "@roomencore/client";
import "../src/views/now-playing";
import "../src/views/house-home";
import type { NowPlaying } from "../src/views/now-playing";
import type { HouseHome } from "../src/views/house-home";
import { group, household } from "./fixtures";

const tv: AudioFormat = { badges: ["Dolby Atmos"], source: "tv", codec: null, bit_depth: null,
  sample_rate: null, input_format: "Dolby Atmos (DD+)" };

const chips = (root: ShadowRoot) => [...root.querySelectorAll("[data-badges] .badge")].map((b) => b.textContent);

async function nowPlaying(g: Group) {
  const el = document.createElement("re-now-playing") as NowPlaying;
  el.group = g;
  document.body.append(el);
  await el.updateComplete;
  return el.shadowRoot!;
}

async function houseStage(g: Group) {
  const el = document.createElement("re-house-home") as HouseHome;
  el.state = household(g);
  el.group = g;
  document.body.append(el);
  await el.updateComplete;
  return el.shadowRoot!;
}

describe("format badges", () => {
  for (const [name, mount] of [["now playing", nowPlaying], ["house stage", houseStage]] as const) {
    it(`${name} shows the badges as chips under the title`, async () => {
      const root = await mount(group({ audio_format: tv }));
      expect(chips(root)).toEqual(["Dolby Atmos"]);
      expect(root.querySelector("[data-badges]")!.getAttribute("aria-label")).toBe("Audio format");
    });
    it(`${name} shows nothing when the format is unknown or has no badge`, async () => {
      for (const audio_format of [null, undefined, { ...tv, badges: [] }]) {
        const root = await mount(group({ audio_format }));
        expect(root.querySelector("[data-badges]")).toBeNull();
      }
    });
  }

  it("keeps the server's order for several badges", async () => {
    const root = await nowPlaying(group({ audio_format: { ...tv, badges: ["Hi-Res", "Lossless"] } }));
    expect(chips(root)).toEqual(["Hi-Res", "Lossless"]);
  });
});

describe("TV on now playing", () => {
  it("shows TV as the title, the input format as the artist and a TV icon as the art", async () => {
    const root = await nowPlaying(group({ audio_format: tv }));
    expect(root.querySelector("h2")!.textContent).toBe("TV");
    expect(root.querySelector(".sub")!.textContent).toBe("Dolby Atmos (DD+)");
    const art = root.querySelector("[data-slot=cur] .art")!;
    expect(art.querySelector("svg")!.outerHTML).toContain("device-tv");
    expect(art.querySelector("img")).toBeNull();
  });
});
