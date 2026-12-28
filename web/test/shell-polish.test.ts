import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { layoutStyles } from "../src/layout-styles";
import { parts, shared } from "../src/shared";

const view = (f: string) => readFileSync(resolve(__dirname, "../src", f), "utf8");

describe("shell polish (CSS contracts)", () => {
  it("a closed sheet panel is hidden, so its glass edge never shows along the bottom of the screen", () => {
    expect(parts.cssText).toMatch(/\.sheet \.panel \{[^}]*visibility: hidden/);
    expect(parts.cssText).toMatch(/\.sheet\[open\] \.panel \{[^}]*visibility: visible/);
  });

  it("sheets become a centred dialog when there is room", () => {
    expect(parts.cssText).toMatch(/@media \(min-width: 700px\) and \(min-height: 560px\)[\s\S]*margin-inline: auto[\s\S]*width: min\(640px/);
  });

  it("the ambient layer overshoots the viewport by more than its blur fades, so no edge shows", () => {
    expect(view("app-root.ts")).toMatch(/\.ambient \{[^}]*inset: -160px/);
  });

  it("a pushed page shares the tab's backdrop and hides the tab it covers", () => {
    const src = view("app-root.ts");
    expect(src).toMatch(/\.push \{[^}]*background: transparent/);
    expect(src).toMatch(/\.stage\[data-covered\], \.push\[data-covered\] \{ visibility: hidden/);
  });

  it("a phone held sideways puts the mini player and the tabs in one row", () => {
    expect(layoutStyles.cssText).toMatch(/@media \(max-height: 500px\)[\s\S]*grid-template-columns: minmax\(0, 1fr\) auto/);
  });

  it("a landscape screen under 700px tall and 600px or wider also puts them in one row", () => {
    expect(layoutStyles.cssText).toContain("(orientation: landscape) and (max-height: 699px) and (min-width: 600px)");
  });

  it("the side rail lifts the tabs out of the dock into the system's column, 44px or more", () => {
    const css = layoutStyles.cssText.replace(/\s+/g, " ");
    expect(css).toMatch(/:host\(\[rail\]:not\(\[house\]\)\) nav \{[^}]*position: fixed/);
    expect(css).toMatch(/:host\(\[rail=right\]:not\(\[house\]\)\) nav \{[^}]*right:/);
    expect(css).toMatch(/:host\(\[rail=left\]:not\(\[house\]\)\) nav \{[^}]*left:/);
    expect(css).toMatch(/:host\(\[rail\]:not\(\[house\]\)\) nav button \{[^}]*min-height: 5\dpx/);
  });

  it("House mode has no blur, so content fades into the page colour under its bottom tabs", () => {
    expect(view("app-root.ts")).toMatch(/:host\(\[house\]\) \.dock::before \{[^}]*linear-gradient\(to top, var\(--bg\)/);
  });

  it("reduced motion: nothing slides, neither the switch and tick nor the cover carousel", () => {
    expect(shared.cssText).toMatch(/prefers-reduced-motion: reduce[\s\S]*input\[type=checkbox\]::after, input\[type=checkbox\]\.switch::after \{ transition: none/);
    expect(view("views/now-playing.ts")).toMatch(/prefers-reduced-motion: reduce\) \{ \.rail \{ transition: none/);
  });

  it("a white cover in dark and a black one in light are toned before text sits on them, in the app and in cards", () => {
    expect(view("theme.css").match(/--amb-img:/g)).toHaveLength(2);
    expect(view("card/base-card.ts").match(/--amb-img:/g)).toHaveLength(2);
    for (const f of ["app-root.ts", "views/now-playing.ts"]) expect(view(f)).toMatch(/(ambient|amb) img \{[^}]*filter: var\(--amb-img\)/);
  });

  it("a checkbox is a round tick and .switch is an on/off switch, drawn once for every view", () => {
    expect(shared.cssText).toMatch(/input\[type=checkbox\] \{[^}]*border-radius: 50%/);
    expect(shared.cssText).toMatch(/input\[type=checkbox\]\.switch \{[^}]*width: 51px/);
  });

  it("on two screens a sheet sits on the right screen", () => {
    expect(parts.cssText).toMatch(/@media \(horizontal-viewport-segments: 2\)[\s\S]*viewport-segment-left 1 0/);
  });

  it("header controls and tab labels meet the 44px and 11px floors", () => {
    expect(view("app-root.ts")).toMatch(/\.gear \{[^}]*min-height: 44px/);
    expect(layoutStyles.cssText).toMatch(/layout=compact\][^}]*nav button \{ font-size: 11px/);
  });
});

it("shelves bleed no further than the page's own padding, so nothing scrolls sideways", () => {
  expect(view("layout-styles.ts")).toMatch(/\[layout=compact\][^{]*\.push \{[^}]*--bleed: var\(--s3\)/);
});

it("the landscape cover's edge fade sits beside the cover, not over it", () => {
  expect(view("views/now-playing.ts")).toMatch(/\.fold > \.deck \{[^}]*padding: var\(--s2\) var\(--s4\);[^}]*mask-image/);
});

it("any sheet, not only the shell's own, puts the tabs and mini player behind it", () => {
  expect(view("app-root.ts")).toMatch(/get over\(\) \{[^}]*this\.manageOpen/);
  expect(view("views/queue-view.ts")).toMatch(/\[data-act=remove\] \{[^}]*color: var\(--bg\)/);
  expect(view("app-root.ts")).toContain('<div class="dock" ?data-back=${over} ?inert=${over}>');
});
