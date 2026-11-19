import { resolve } from "node:path";
import { defineConfig } from "vite";

/** The Home Assistant card: one self-contained ES module (Lit bundled, no font files), served by the integration. */
export default defineConfig({
  publicDir: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: resolve(__dirname, "../custom_components/roomencore/www"),
    emptyOutDir: false,
    lib: { entry: resolve(__dirname, "src/card/roomencore-panel.ts"), formats: ["es"], fileName: () => "roomencore-panel.js" },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
