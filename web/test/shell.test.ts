import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { destinations, titleOf } from "../src/destinations";

const themeCss = readFileSync(resolve(__dirname, "../src/theme.css"), "utf8");

describe("destinations", () => {
  it("standalone has four destinations in order", () => {
    expect(destinations(false).map((d) => d.tab)).toEqual(["home", "books", "discover", "system"]);
    expect(destinations(false).map((d) => d.label)).toEqual(["Home", "Library", "Discover", "System"]);
  });
  it("house keeps its own tabs", () => {
    expect(destinations(true).map((d) => d.label)).toEqual(["Playing", "Search", "Library"]);
  });
  it("titleOf names the search route", () => {
    expect(titleOf("search", false)).toBe("Search");
    expect(titleOf("home", true)).toBe("Playing");
  });
  it("adds the two large spacing tokens", () => {
    expect(themeCss).toContain("--s6: 32px");
    expect(themeCss).toContain("--s7: 48px");
  });
});
