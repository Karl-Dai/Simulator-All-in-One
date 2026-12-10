# 第三方组件说明：`bilalgursen/liquid-glass`

## 来源与许可

- **上游仓库**：[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)
- **固定版本 Commit**：`bd3f6213581817b8f376e4183882c1b5e5683b1c`
- **许可证**：MIT License（Copyright (c) 2026 Bilal Abdullah Gürşen）。完整许可见 [LICENSE](../../ui/glass/vendor/LICENSE)。

## 原样复制文件（不可修改着色器与弹簧常量）

下列文件逐字节复制自上游仓库 `src/components/liquid-glass/`，SHA-256 由 [test_glass_vendor.py](../../scripts/tests/test_glass_vendor.py) 校验。

| 本地文件 | 上游对应 | SHA-256 |
| --- | --- | --- |
| `ui/glass/vendor/engine.ts` | `src/components/liquid-glass/engine.ts` | `039cdf773335016243c7db7e60faf7038e555878bd8b6f34295e9a280acbd680` |
| `ui/glass/vendor/dom-snapshot.ts` | `src/components/liquid-glass/dom-snapshot.ts` | `219d64087296dc4e6890f986cd5a6f4ec48d20418b4b4926392a3965ae5f7866` |

## Vue 3 绑定层移植文件

下列文件由上游 React 绑定层逐行移植为 Vue 3 Composition API，保留原物理与光学常量，无 `@ui-sdk/react` 或 `@lucide/vue` 依赖：

| 本地文件 | 上游对应 | 说明 |
| --- | --- | --- |
| `ui/glass/glassStyles.ts` | `glass-layer.tsx`（类型、CSS 与 `whenSettled` / `followGlass`） | 使用 `<style data-liquid-glass="1">` 单次注入 `<head>` |
| `ui/glass/GlassLayer.vue` | `glass-layer.tsx`（`GlassLayer`） | 响应 `glassMode`（运行时 WebGL2 / `prefers-reduced-transparency` 检测） |
| `ui/glass/GlassLens.vue` | `glass-lens.tsx`（`GlassLens`） | 分段控件滑动折射镜片 |
