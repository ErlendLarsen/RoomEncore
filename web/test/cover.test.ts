import { describe, expect, it } from "vitest";
import { render } from "lit";
import { cover } from "../src/views/bits";

const track = { title: "T", artist: null, album: null, art_url: "http://10.0.0.5:1400/getaa?u=x", duration_s: 180 } as never;

describe("cover()", () => {
  it("loads at once (always on screen) and only shows the image once it has fully arrived", () => {
    const host = document.createElement("div");
    render(cover(track, "x"), host);
    const img = host.querySelector("img")!;
    expect(img.getAttribute("loading")).toBeNull();
    expect(img.getAttribute("decoding")).toBe("async");
    expect(img.hasAttribute("data-ready")).toBe(false);
    img.dispatchEvent(new Event("load"));
    expect(img.hasAttribute("data-ready")).toBe(true);
  });
});
