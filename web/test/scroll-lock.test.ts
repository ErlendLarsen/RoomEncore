import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCK_ATTR, setScrollLock } from "../src/scroll-lock";
import { parts } from "../src/shared";
const theme = readFileSync(resolve(__dirname, "../src/theme.css"), "utf8");

describe("scroll lock", () => {
  it("marks and unmarks its scroller", () => {
    const el = document.createElement("div");
    setScrollLock(true, el);
    expect(el.hasAttribute(LOCK_ATTR)).toBe(true);
    setScrollLock(true, el);
    setScrollLock(false, el);
    expect(el.hasAttribute(LOCK_ATTR)).toBe(false);
    expect(document.documentElement.hasAttribute(LOCK_ATTR)).toBe(false);
  });

  it("theme.css never lets the document scroll while the app is its own scroller", () => {
    const block = theme.match(/html:has\([^{]*re-app\[app-scroll\]\)[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(block).toMatch(/overflow:\s*hidden/);
    expect(block).toMatch(/overscroll-behavior:\s*none/);
    expect(block).toMatch(/scrollbar-gutter:\s*auto/);
    expect(theme).not.toMatch(/data-re-lock/);
  });

  it("the fallback is low-specificity so per-view .panel rules win, and full-height panels opt out", () => {
    expect(parts.cssText).toMatch(/:where\(\.sheet\)\s+\.panel\s*\{[^}]*max-height:\s*calc\(var\(--card-h, 100dvh\)/);
    expect(parts.cssText).not.toMatch(/\.sheet \.panel \{[^}]*max-height/);
    const src = (f: string) => readFileSync(resolve(__dirname, "../src/views", f), "utf8");
    expect(src("now-playing.ts")).toMatch(/\.panel \{ top: 0; max-height: none;/);
    expect(src("queue-view.ts")).toMatch(/\.panel \{ top: calc\(var\(--sa-t\) \+ 24px\); max-height: none;/);
    expect(src("queue-view.ts")).toMatch(/:host\(\[inline\]\) \.sheet \.panel \{[^}]*max-height: none;/);
  });

  it("a sheet panel taller than the viewport scrolls inside itself, never sideways", () => {
    const block = parts.cssText.match(/:where\(\.sheet\)\s+\.panel\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(block).toMatch(/max-height:\s*calc\(var\(--card-h, 100dvh\)/);
    expect(block).toMatch(/overflow-y:\s*auto/);
    expect(block).toMatch(/overflow-x:\s*hidden/);
    expect(block).toMatch(/overscroll-behavior:\s*contain/);
  });
});
