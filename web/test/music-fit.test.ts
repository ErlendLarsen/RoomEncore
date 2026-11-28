import { describe, expect, it } from "vitest";
import "../src/app-root";
import "../src/views/house-home";
import "../src/views/now-playing";

const css = (tag: string) => {
  const C = customElements.get(tag) as unknown as { styles: unknown };
  return [C.styles].flat(Infinity).map((s) => (s as { cssText: string }).cssText).join("\n").replace(/\s+/g, " ");
};

describe("music dashboard fits its controls", () => {
  it("now playing: the deck takes the free height and the art is the largest square in it", () => {
    const c = css("re-now-playing");
    expect(c).toMatch(/\.deck \{[^}]*flex: 1 1 0;[^}]*container-type: size;/);
    expect(c).toMatch(/\.rail \{[^}]*width: min\(100%, 100cqh\)/);
  });

  it("dash: the cover is capped by the card's height less the rest of the stage", () => {
    const c = css("re-house-home");
    expect(c).toMatch(/--fit: max\(160px, var\(--card-h, 100dvh\) - var\(--head-h, 64px\) - var\(--dock-h, 0px\) - var\(--rest, 240px\)/);
    expect(c).toMatch(/\.stage \.coverwrap \{ width: min\(100%, var\(--fit\)\)/);
  });

  it("dash: the side column never grows past its track (a long Scenes row scrolls inside it)", () => {
    expect(css("re-house-home")).toMatch(/\.side \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("house tab bar has no dark backdrop", () => {
    const c = css("re-app");
    const dock = c.match(/:host\(\[house\]\) \.dock \{([^}]*)\}/)![1]!;
    expect(dock).not.toMatch(/background/);
  });
});
