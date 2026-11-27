import { describe, expect, it } from "vitest";
import "../src/app-root";
import { hingeStyles } from "../src/hinge-styles";

const text = () => hingeStyles.cssText.replace(/\s+/g, " ").trim();

describe("hinge styles", () => {
  it("only inside the segment query", () => {
    expect(text().startsWith("@media (horizontal-viewport-segments: 2)")).toBe(true);
    expect(text().match(/@media/g)).toHaveLength(1);
  });
  it("scoped to split, not house", () => {
    expect(text()).toMatch(/:host\(\[layout=split\]:not\(\[house\]\)\) \.panes/);
    for (const w of ["wide", "compact", "phone"]) expect(text()).not.toContain(w);
  });
  it("first column ends before the hinge", () => {
    expect(text()).toContain("env(viewport-segment-right 0 0, 50vw)");
    expect(text()).toContain("max(0px,");
  });
  it("gap covers the hinge", () => {
    expect(text()).toMatch(/column-gap: [^;]*env\(viewport-segment-left 1 0, 50vw\)/);
  });
  it("bar sits on the right segment", () => {
    const m = text().match(/\.dock \{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("env(viewport-segment-left 1 0, 50vw)");
    expect(m![1]).toContain("transform: none");
  });
  it("re-app uses it", () => {
    expect((customElements.get("re-app") as any).elementStyles).toContain(hingeStyles);
  });
});
