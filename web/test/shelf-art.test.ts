import { afterEach, expect, it } from "vitest";
import { render } from "lit";
import { setArtBuilder, webArtSrc } from "../src/art";
import { tileArt } from "../src/views/shelf";

afterEach(() => setArtBuilder((u) => webArtSrc(u)));

it("loads shelf art through the art builder", () => {
  setArtBuilder((u) => "/proxy?u=" + u);
  const box = document.createElement("div");
  render(tileArt("http://speaker/a.png", "music"), box);
  expect(box.querySelector("img")!.getAttribute("src")).toBe("/proxy?u=http://speaker/a.png");
});

it("shows the next cover after one failed to load", () => {
  const box = document.createElement("div");
  render(tileArt("a.png", "music"), box);
  box.querySelector("img")!.dispatchEvent(new Event("error"));
  render(tileArt("b.png", "music"), box);
  expect(box.querySelector("img")?.getAttribute("src")).toBe("b.png");
});
