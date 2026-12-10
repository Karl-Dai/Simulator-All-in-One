import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { buildSimlabAliases } from "../../../scripts/simlab-vite";

// Component tests run under happy-dom. Only *.test.ts here — the existing
// plain-Node *.test.mjs files (i18n / rate) keep running via `node` directly.
export default defineConfig({
  plugins: [vue()],
  resolve: { alias: buildSimlabAliases(import.meta.url, { tauri: true }) },
  test: {
    environment: "happy-dom",
    include: ["tests/**/*.test.ts"],
  },
});
