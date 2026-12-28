import { describe, expect, it } from "vitest";
import { render } from "lit";
import { cover, coverKeeper } from "../src/views/bits";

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

describe("cover() while the next art downloads", () => {
  const t = (n: string) => ({ ...(track as object), art_url: `http://a/${n}.jpg` }) as never;
  const setup = () => {
    const host = document.createElement("div"), keep = coverKeeper();
    const show = (tr: { art_url: string | null }, at?: string) =>
      render(cover(tr as never, "", "music", keep((tr as { art_url: string | null }).art_url, at)), host);
    const srcs = () => [...host.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    const fire = (type: string) => [...host.querySelectorAll("img")].at(-1)!.dispatchEvent(new Event(type));
    return { show, srcs, fire };
  };

  it("keeps the loaded cover under the incoming one, over a quick double skip too", () => {
    const { show, srcs, fire } = setup();
    show(t("k1")); fire("load");
    show(t("k2"));
    show(t("k3"));
    expect(srcs()).toEqual(["http://a/k1.jpg", "http://a/k3.jpg"]);
    fire("load");
    show(t("k3"));
    expect(srcs()).toEqual(["http://a/k1.jpg", "http://a/k3.jpg"]); // stays for the crossfade
  });

  it("drops it for a track without art, another group, or art that fails", () => {
    const { show, srcs, fire } = setup();
    show(t("d1")); fire("load");
    show({ art_url: null } as never);
    expect(srcs()).toEqual([]);
    show(t("d2"));
    expect(srcs()).toEqual(["http://a/d2.jpg"]);
    fire("load");
    show(t("d3"), "other group");
    expect(srcs()).toEqual(["http://a/d3.jpg"]);
    fire("load");
    show(t("d4"), "other group"); fire("error");
    expect(srcs()).toEqual([]); // the glyph
    show(t("d5"), "other group");
    expect(srcs()).toEqual(["http://a/d5.jpg"]);
  });
});
