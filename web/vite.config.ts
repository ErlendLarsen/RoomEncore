import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { proxy: { "/api": { target: process.env.ROOMENCORE_DEV_API ?? "http://localhost:8584", ws: true } } },
  test: { environment: "happy-dom", setupFiles: ["test/setup.ts"] },
});
