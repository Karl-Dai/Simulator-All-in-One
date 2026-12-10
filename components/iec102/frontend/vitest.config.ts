import { defineConfig } from "vitest/config"
import { buildSimlabAliases } from "../../../scripts/simlab-vite"

export default defineConfig({
  resolve: { alias: buildSimlabAliases(import.meta.url, { tauri: true }) },
  test: { environment: "jsdom", include: ["src/**/*.test.ts"] },
})
