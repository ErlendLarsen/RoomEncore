import { describe, expect, it } from "vitest";
import type { MediaItem } from "@roomencore/client";
import { isStation, splitFavourites } from "../src/radio";

const m = (id: string, queueable: boolean): MediaItem => ({
  id, title: id, subtitle: null, art_url: null, kind: "station" as never, service: "s", uri: id, metadata: null, queueable,
});

describe("radio", () => {
  it("splits stations from favourites, keeping order", () => {
    const r = splitFavourites([m("a", false), m("b", true), m("c", false), m("d", true)]);
    expect(r.stations.map((i) => i.id)).toEqual(["a", "c"]);
    expect(r.favourites.map((i) => i.id)).toEqual(["b", "d"]);
  });
  it("an empty list gives two empty arrays", () => {
    expect(splitFavourites([])).toEqual({ stations: [], favourites: [] });
  });
  it("isStation is true for a station", () => {
    expect(isStation(m("a", false))).toBe(true);
    expect(isStation(m("a", true))).toBe(false);
  });
});
