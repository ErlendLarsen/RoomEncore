import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { playerMenuItems, type PlayerMenuItem } from "../src/player-menu";
import "../src/views/player-menu";
import type { PlayerMenu } from "../src/views/player-menu";
import "../src/views/now-playing";
import type { NowPlaying } from "../src/views/now-playing";
import { group, household } from "./fixtures";

const speakers = (eq = true) => Object.values(household().speakers).map((r) => ({ ...r, eq_supported: eq }));
const ids = (...a: Parameters<typeof playerMenuItems>) => playerMenuItems(...a).map((i) => i.id);

describe("playerMenuItems", () => {
  it("lists the four rows for a queue track on an EQ speaker", () => {
    expect(ids(group(), speakers(), 0)).toEqual(["crossfade", "sleep", "eq", "playlist"]);
  });

  it("crossfade shows its state", () => {
    const off = playerMenuItems(group(), speakers(), 0)[0]!;
    expect(off).toMatchObject({ id: "crossfade", checked: false, value: "Off" });
    const on = playerMenuItems(group({ crossfade: true }), speakers(), 0)[0]!;
    expect(on).toMatchObject({ checked: true, value: "On" });
  });

  it("sleep shows the minutes left", () => {
    const now = 100000;
    const g = group({ sleep_timer_s: 1800, sleep_timer_at: now - 7 * 60 });
    expect(playerMenuItems(g, speakers(), now)[1]).toMatchObject({ id: "sleep", value: "23 min left" });
    expect(playerMenuItems(group(), speakers(), now)[1]).toMatchObject({ id: "sleep", value: "Off" });
  });

  it("no EQ item without a capable speaker", () => {
    expect(ids(group(), speakers(false), 0)).not.toContain("eq");
  });

  it("no playlist item for a radio stream", () => {
    const radio = group({ track: { ...group().track!, uri: "x-sonosapi-stream:s1" } });
    expect(ids(radio, speakers(), 0)).not.toContain("playlist");
    expect(ids(group({ queue_position: null }), speakers(), 0)).not.toContain("playlist");
  });

  it("View album and View artist show only with a song ref (the caller passes none without links)", () => {
    expect(ids(group(), speakers(), 0, "spotify:track:spotify:track:abc").slice(-3)).toEqual(["album", "artist", "radio"]);
    expect(playerMenuItems(group(), speakers(), 0, "spotify:track:spotify:track:abc").slice(-3).map((i) => i.label))
      .toEqual(["View album", "View artist", "Start Radio"]);
    expect(ids(group(), speakers(), 0, null)).not.toContain("album");
    expect(ids(group(), speakers(), 0)).not.toContain("artist");
  });

  it("nothing without a group", () => {
    expect(playerMenuItems(null, [], 0)).toEqual([]);
  });

  it("never offers the hidden items", () => {
    const radio = group({ track: { ...group().track!, uri: "x-sonosapi-stream:s1" } });
    for (const g of [group(), radio, group({ crossfade: true })])
      for (const i of playerMenuItems(g, speakers(), 0)) expect(i.label).not.toMatch(/TV|Autoplay|Radio|artist|album/i);
  });
});

afterEach(() => { document.body.innerHTML = ""; });

describe("<re-player-menu>", () => {
  const items: PlayerMenuItem[] = [
    { id: "crossfade", label: "Crossfade", checked: true, value: "On" },
    { id: "sleep", label: "Sleep timer", value: "Off" },
    { id: "eq", label: "EQ" },
  ];
  async function mount(list = items, open = true) {
    const el = document.createElement("re-player-menu") as PlayerMenu;
    el.items = list; el.heading = "Dreams"; el.open = open;
    document.body.append(el);
    await el.updateComplete;
    return el;
  }

  it("renders a row per item with its value", async () => {
    const el = await mount(items.slice(0, 2));
    const rows = el.shadowRoot!.querySelectorAll(".go");
    expect(rows.length).toBe(2);
    expect(rows[0]!.textContent).toContain("Crossfade");
    expect(rows[0]!.textContent).toContain("On");
  });

  it("a checkable row exposes its state", async () => {
    const el = await mount();
    const row = el.shadowRoot!.querySelector("[data-menu=crossfade]")!;
    expect(row.getAttribute("role")).toBe("menuitemcheckbox");
    expect(row.getAttribute("aria-checked")).toBe("true");
    expect(el.shadowRoot!.querySelector("[data-menu=sleep]")!.getAttribute("role")).toBe("menuitem");
  });

  it("a row fires choose with its id", async () => {
    const el = await mount();
    const on = vi.fn();
    el.addEventListener("choose", (e) => on((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>("[data-menu=eq]")!.click();
    expect(on).toHaveBeenCalledWith("eq");
  });

  it("scrim and Escape fire close", async () => {
    const el = await mount();
    const on = vi.fn();
    el.addEventListener("close", on);
    el.shadowRoot!.querySelector<HTMLElement>(".scrim")!.click();
    el.shadowRoot!.querySelector(".panel")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(on).toHaveBeenCalledTimes(2);
  });

  it("focuses the first row when opened", async () => {
    const el = await mount(items, false);
    el.open = true;
    await el.updateComplete;
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector(".go"));
  });

  it("renders nothing but the heading for an empty list", async () => {
    const el = await mount([]);
    expect(el.shadowRoot!.querySelectorAll(".go").length).toBe(0);
    expect(el.shadowRoot!.querySelector("p")!.textContent).toBe("Dreams");
  });
});

describe("<re-now-playing> View album and View artist", () => {
  const spotify = (id: string, title: string) => group({
    track: { ...group().track!, title, uri: `x-sonos-spotify:spotify%3Atrack%3A${id}?sid=9&flags=8232&sn=1` } });
  async function player(links: string[], g = spotify("one", "Dreams")) {
    const el = document.createElement("re-now-playing") as NowPlaying;
    el.group = g; el.speakers = speakers(); el.links = links; el.open = true;
    document.body.append(el);
    await el.updateComplete;
    const menu = () => el.shadowRoot!.querySelector("re-player-menu") as PlayerMenu;
    el.shadowRoot!.querySelector<HTMLElement>("[data-more]")!.click();
    await el.updateComplete;
    await menu().updateComplete;
    const row = (id: string) => menu().shadowRoot!.querySelector<HTMLElement>(`[data-menu=${id}]`);
    return { el, menu, row };
  }

  it("has no rows without links, or for a song of no known service", async () => {
    expect((await player([])).row("album")).toBeNull();
    expect((await player(["spotify"], group())).row("artist")).toBeNull();
  });

  it("offers an Apple song the rows only when apple has links", async () => {
    const apple = group({ track: { ...group().track!, uri: "x-sonos-http:song%3a123.mp4?sid=204&sn=2" } });
    expect((await player(["spotify"], apple)).row("album")).toBeNull();
    const { el, row } = await player(["apple"], apple);
    const on = vi.fn();
    el.addEventListener("view-links", (e) => on((e as CustomEvent).detail));
    row("album")!.click();
    expect(on).toHaveBeenCalledWith({ ref: "apple:track:123", to: "album" });
  });

  it("asks for the song the menu was opened on, even after the track changes", async () => {
    const { el, menu, row } = await player(["spotify"]);
    const on = vi.fn();
    el.addEventListener("view-links", (e) => on((e as CustomEvent).detail));
    el.group = spotify("two", "Landslide");
    await el.updateComplete;
    await menu().updateComplete;
    expect(menu().heading).toBe("Dreams");
    row("artist")!.click();
    expect(on).toHaveBeenCalledWith({ ref: "spotify:track:spotify:track:one", to: "artist" });
    el.shadowRoot!.querySelector<HTMLElement>("[data-more]")!.click();
    el.group = spotify("three", "Sara");
    await el.updateComplete;
    await menu().updateComplete;
    row("radio")!.click();
    expect(on).toHaveBeenLastCalledWith({ ref: "spotify:track:spotify:track:two", to: "radio" });
  });
});
