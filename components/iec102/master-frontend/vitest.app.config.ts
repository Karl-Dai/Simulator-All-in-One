// Vue 组件测试配置：导入 App.vue 的用例需要 @vitejs/plugin-vue。
// 原有的 vitest.config.ts 没有该插件，保留不动；npm test 同时跑两份配置。
import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"
import { buildSimlabAliases } from "../../../scripts/simlab-vite"

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: buildSimlabAliases(import.meta.url, { tauri: true }) },
  test: { environment: "jsdom", include: ["src/**/*.app-test.ts"] },
})
