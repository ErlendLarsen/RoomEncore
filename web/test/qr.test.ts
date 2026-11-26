import { describe, expect, it } from "vitest";
import { qrSvg } from "../src/qr";

const size = (svg: string) => Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);

describe("qrSvg", () => {
  it("draws dark modules as one currentColor path on a white square", () => {
    const svg = qrSvg("http://192.168.1.5:8584/party#c=abc");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('fill="#fff"');
    expect(svg.match(/<path/g)).toHaveLength(1);
    expect(svg).toContain('fill="currentColor"');
    expect(svg).toMatch(/d="M\d+ \d+h\d+v1h-\d+z/);
  });

  it("has a quiet zone of `margin` modules on each side", () => {
    const a = size(qrSvg("x", { margin: 0 }));
    expect(size(qrSvg("x", { margin: 4 }))).toBe(a + 8);
    expect(size(qrSvg("x"))).toBe(a + 4); // default margin 2
  });

  it("grows with the text", () => {
    expect(size(qrSvg("x".repeat(200)))).toBeGreaterThan(size(qrSvg("x")));
  });

  it("is parsed by the DOM as an svg", () => {
    const d = document.createElement("div");
    d.innerHTML = qrSvg("hello");
    expect(d.querySelector("svg path")).not.toBeNull();
  });
});
