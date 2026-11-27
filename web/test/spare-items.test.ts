import { describe, expect, it } from "vitest";
import type { MediaItem } from "@roomencore/client";
import { spareItems } from "../src/spare-items";

const item = (id: string, queueable: boolean): MediaItem => ({
  id, title: id, subtitle: null, art_url: null, kind: queueable ? "favorite" : "station",
  service: "Sonos", uri: `u:${id}`, metadata: null, queueable,
});
const all = [item("a", true), item("r", false), item("b", true)];

describe("spareItems", () => {
  it("favourites are the queueable ones", () => {
    const r = spareItems(all, "favourites");
    expect(r.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(r.title).toBe("Favourites");
  });
  it("radio is the non-queueable ones", () => {
    const r = spareItems(all, "radio");
    expect(r.items.map((i) => i.id)).toEqual(["r"]);
    expect(r).toMatchObject({ side: "radio", title: "Radio" });
  });
  it("radio falls back", () => {
    const r = spareItems([item("a", true), item("b", true)], "radio");
    expect(r).toMatchObject({ side: "favourites", title: "Favourites" });
    expect(r.items).toHaveLength(2);
  });
  it("nothing at all", () => expect(spareItems([], "favourites").items).toHaveLength(0));
});
