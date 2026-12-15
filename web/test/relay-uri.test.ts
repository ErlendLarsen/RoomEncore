import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { RELAY_URI } from "../src/spotify-setup";

it("web and server RELAY_URI match", () => {
  const py = readFileSync("../server/src/roomencore/music/providers/spotify_web/pkce.py", "utf8");
  expect(py).toContain(RELAY_URI);
});
