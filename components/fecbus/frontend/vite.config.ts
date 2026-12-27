import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { buildSimlabAliases } from '../../../scripts/simlab-vite'

export default defineConfig({
  plugins: [vue()],
  build: { outDir: '../assets/dist', emptyOutDir: true },
  resolve: { alias: buildSimlabAliases(import.meta.url) },
  server: { fs: { allow: ['.', '../../../ui'] } },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] }
})
