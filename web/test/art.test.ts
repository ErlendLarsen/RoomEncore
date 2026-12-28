import { describe, expect, it } from "vitest";
import { setArtToken, webArtSrc as artSrc } from "../src/art";
import { artSrc as served } from "../src/art";

describe("artSrc", () => {
  it("routes speaker http art through the server on an https page", () => {
    setArtToken("t k");
    expect(artSrc("http://10.0.0.5:1400/getaa?u=x", "https:"))
      .toBe("/api/v1/art?u=http%3A%2F%2F10.0.0.5%3A1400%2Fgetaa%3Fu%3Dx&token=t%20k");
  });
  it("leaves https art and plain-http pages alone", () => {
    expect(artSrc("https://cdn/a.jpg", "https:")).toBe("https://cdn/a.jpg");
    expect(artSrc("http://10.0.0.5:1400/a", "http:")).toBe("http://10.0.0.5:1400/a");
  });
});

it("asks Apple for the larger size when a saved item still has the 300px URL", () => {
  const old = "https://is1-ssl.mzstatic.com/image/thumb/a/300x300bb.jpg";
  expect(served(old)).toBe("https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg");
  expect(served("https://img.example/300x300bb.jpg")).toBe("https://img.example/300x300bb.jpg");
});
