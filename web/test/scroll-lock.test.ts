import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LOCK_ATTR, setScrollLock } from "../src/scroll-lock";
import { parts } from "../src/shared";
const theme = readFileSync(resolve(__dirname, "../src/theme.css"), "utf8");

afterEach(() => document.documentElement.removeAttribute(LOCK_ATTR));

describe("scroll lock", () => {
  it("marks and unmarks <html>", () => {
    setScrollLock(true);
    expect(document.documentElement.hasAttribute(LOCK_ATTR)).toBe(true);
    setScrollLock(true);
    setScrollLock(false);
    expect(document.documentElement.hasAttribute(LOCK_ATTR)).toBe(false);
  });

  it("theme.css stops the document scrolling and bouncing while locked", () => {
    expect(theme).toMatch(/html\[data-re-lock\][^{]*\{[^}]*overflow:\s*hidden/);
    expect(theme).toMatch(/html\[data-re-lock\][^{]*\{[^}]*overscroll-behavior:\s*none/);
    expect(theme).toMatch(/html\[data-re-lock\] body/);
  });

  it("the fallback is low-specificity so per-view .panel rules win, and full-height panels opt out", () => {
    expect(parts.cssText).toMatch(/:where\(\.sheet\) \.panel \{[^}]*max-height:\s*calc\(100dvh/);
    expect(parts.cssText).not.toMatch(/\.sheet \.panel \{[^}]*max-height/);
    const src = (f: string) => readFileSync(resolve(__dirname, "../src/views", f), "utf8");
    expect(src("now-playing.ts")).toMatch(/\.panel \{ top: 0; max-height: none;/);
    expect(src("queue-view.ts")).toMatch(/\.panel \{ top: calc\(var\(--sa-t\) \+ 24px\); max-height: none;/);
    expect(src("queue-view.ts")).toMatch(/:host\(\[inline\]\) \.sheet \.panel \{[^}]*max-height: none;/);
  });

  it("a sheet panel taller than the viewport scrolls inside itself", () => {
    const m = parts.cssText.replace(/\s+/g, " ").match(/\:where\(\.sheet\) \.panel \{[^}]*max-height:\s*calc\(100dvh - var\(--sa-t\) - 24px\)[^}]*\}/);
    expect(m?.[0]).toMatch(/overflow-y:\s*auto/);
    expect(m?.[0]).toMatch(/overscroll-behavior:\s*contain/);
  });
});
