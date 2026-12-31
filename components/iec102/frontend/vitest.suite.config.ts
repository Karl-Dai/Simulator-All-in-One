// 套件模式组件测试配置：设置 VITE_SIMLAB_SUITE=1 再导入 App.vue。
import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"
import { buildSimlabAliases } from "../../../scripts/simlab-vite"

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: buildSimlabAliases(import.meta.url, { tauri: true }) },
  define: { "import.meta.env.VITE_SIMLAB_SUITE": JSON.stringify("1") },
  test: { environment: "jsdom", include: ["src/**/*.suite-test.ts"] },
})
