import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { proxy: { "/api": { target: "http://localhost:8584", ws: true } } },
  test: { environment: "happy-dom", setupFiles: ["test/setup.ts"] },
});
