# SimLab UI 简化与统一

2026-10-30，根据实际使用反馈，将主入口和八个子模拟器统一为黑白灰加少量蓝色。主入口改为四行协议列表，每行直接提供两个角色按钮；移除侧栏、大卡片、重复英文说明、彩色图标底和重复的最近使用区。语言和外观集中到设置页。

## 外观规则

2026-12-10 将主入口和十二个角色前端的外层框架升级为 Liquid Glass，保留黑白灰加蓝色语义与独立协议工作流。上游版本和许可见[第三方组件说明](third-party/liquid-glass.md)。

- **三层材质**：
  - **平面（`.sl-flat`）**：实时数据表、寄存器表、连接树、日志区和表单表格正文保持不透明 `--surface`（独立模式回退 `--c-base`），无 `backdrop-filter`，保证高频刷新可读性与性能。
  - **CSS 玻璃（`.sl-glass` / `.sl-glass-strong`）**：全局工具栏、菜单栏、侧栏、状态栏、按钮、输入框与子窗口弹窗/菜单使用半透明背景、1 px 边缘高光、`backdrop-filter` 和柔和阴影。玻璃容器内部控件使用 `--glass-control` 填充，不叠加第二层 `backdrop-filter`；弹窗遮罩 `.sl-scrim` 仅压暗背景而不模糊，方便填写写入/控制表单时对照下方测点数据；按钮不对 `background-color` 或 `color` 做主题切换过渡，避免浅深色切换时滞后。
  - **WebGL 玻璃（`GlassLayer.vue` / `GlassLens.vue`）**通过 `ui/glass/capability.ts` 检测 WebGL2 和系统透明度设置。支持 WebGL2 时，主入口协议卡片、分段控件滑块、提示条与错误弹窗使用折射效果。卡片和浮层跳过相邻玻璃容器和画布的快照，降低绘制开销。WebGL2 不可用或绘图上下文丢失时退回 CSS 玻璃。系统启用降低透明度时，玻璃表面改为不透明平面。
- **既有中性语义不变**：本机 UI 字体、等宽数字（`tabular-nums`）、蓝色选中与焦点、绿/红/琥珀运行状态、4.5:1 最低对比度以及 `prefers-reduced-motion` 支持全部保留。协议本地浅/深或 Catppuccin 数据区配色继续由各协议保留。
- **两种接入方式等效**：协议页面可在 `tokens.css`（或组件 `:not(.sl-glass)`）提供独立模式回退，直接静态挂载 `.sl-glass` / `.sl-glass-strong` / `.sl-scrim` / `.sl-backdrop`，也可在套件模式按 `data-simlab` 门控挂载，两种接法视觉与回退行为一致。
- 保留各协议工作流和独立窗口。主题同步 IPC 只返回外观值，不返回收藏或工程数据。
- 子窗口在可见时每 1.5 秒读取套件外观，回到前台立即刷新。系统主题变化会刷新外观，读取失败保留上次主题并记录警告。
- 工具栏和空状态使用 SVG 线框图标，保留按钮文字、键盘焦点和减少动态效果支持。

## 主入口窗口

- macOS 使用 `mac.TitleBarDefault()`，标题栏与网页内容分开。
- 默认内容大小 960×680，最小 760×560，减少默认窗口过大带来的摆放限制。
- 顶部空白区域设置 `--wails-draggable: drag`；导航、设置按钮及其后代设置 `no-drag`，确保点击不触发窗口拖动。
- 2026-10-30 的中性界面构建曾安装到 `/Applications/SimLab.app`。当时的旧应用备份在 `.validation/neutral-ui/previous-installed-SimLab.app`。

## 共享源与维护

monorepo 迁移后，`ui/` 作为直接共享源通过 `scripts/simlab-vite.ts`（`simlab-ui` 别名）向主入口和 12 个角色前端提供，不再生成或同步静态副本：

- 基础样式与协议桥接：`ui/tokens.css`、`ui/components.css`、`ui/Icon.vue`、`ui/theme.ts`、`ui/appearance.ts`、`ui/modal.ts`、`ui/configClose.ts`、`ui/configPreferences.ts`。
- 玻璃层与共享控件：`ui/glass/material.css`、`ui/glass/capability.ts`、`ui/glass/glassStyles.ts`、`ui/glass/GlassLayer.vue`、`ui/glass/GlassLens.vue`、`ui/glass/iec10x.css`、`ui/glass/vendor/*`、`ui/components/Sl*.vue`。
- 主入口及所有角色前端均为 `ui/` 直接消费方，构建测试须在 `ES2020`、`erasableSyntaxOnly`、`verbatimModuleSyntax` 约束下保持零外部图标库依赖（`ui/` 禁用 `@lucide/vue`）。

## 2026-12-10 Liquid Glass 验收

- 主入口和十二个角色的套件前端构建通过。Node 22.23.4 下 811 项前端测试通过。
- Chromium 验证了深浅色、CSS 回退和降低透明度。主入口图像中十四个文字采样的最低对比度为 5.64:1。
- SwiftShader 与四倍 CPU 降速下，主入口卡片、提示条和错误弹窗单次快照耗时峰值分别为 3.1 ms、2.0 ms 和 0.9 ms。页面静止时未触发快照。
- 使用隔离数据目录运行 macOS 原生主入口，验证了收藏、筛选和浅色设置。角色页面以 Chromium 和模拟原生桥接验收。

## 2026-10-30 中性界面验收

证据位于 `.validation/neutral-ui/`；截图位于 `output/playwright/neutral-*.png`。

- 主入口与八个子应用的生产前端和 macOS ARM64 原生构建通过。
- 主入口／主题测试 10 项、Python 套件测试 17 项、Go 套件／外观接口 race 测试以及 `go vet ./...` 通过。
- Chromium 检查主入口在 960、760、375 px 宽度下的布局，中英文、收藏、启动反馈和设置流程；检查顶部拖动样式及按钮后代的 no-drag。此验证使用显式原生桥接夹具，不代表真实窗口位移。
- 八角色浅色／深色共 16 个视图检查共享颜色和减少动态效果；七组语义文字与表面的最低对比度为 5.16:1。这不等同于所有业务状态的完整无障碍审计。
- 新套件收集、签名结构和八个内置载荷校验通过；实际安装路径再次执行 `--verify`，结果 8/8 就绪。
- computer 已读取新安装主入口、点击设置并返回全部模拟器页，确认实际界面已更新。
- **拖动验收仍不完整**：新进程的原生拖动接口持续返回 `noWindowsAvailable`；重绑名称／路径、重置控制会话及尝试激活后仍未获得可验证的位移。窗口配置与拖动区域已修改，但不能据此声称真实拖动已通过。
- Windows、Linux 尚未执行本轮原生 UI 验收。

此前完整子前端回归中：IEC104 主站 122 项、PMU 主站 34 项、OPC UA 客户端 17 项通过；IEC104 子站 305 项通过、4 项旧工具栏测试失败，同样失败已在改动前补丁的独立基线复现，本轮没有改动这些协议操作或更新机制。
