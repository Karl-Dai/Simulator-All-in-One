# Changelog

Notable changes are documented in English and Chinese, following Keep a Changelog.

## [0.3.0] - 2026-12-10

### Highlights / 亮点

- 主入口和六个协议的十二个角色统一为 Liquid Glass 外观，支持浅色和深色。 / The launcher and all twelve simulators across six protocols share a Liquid Glass interface in light and dark themes.
- 主入口支持 WebGL 折射。WebGL 不可用时自动使用 CSS 玻璃，系统启用降低透明度时采用不透明背景。 / The launcher uses WebGL refraction with a CSS fallback and switches to opaque surfaces when reduced transparency is enabled.
- 实时数据表、连接树和日志保留不透明底色，工作区的测点和报文仍清晰可读。 / Live tables, connection trees, and logs keep opaque backgrounds for readable measurements and frames.

### Changed / 改进

- 工具栏、菜单、侧栏和弹窗采用共享外观。IEC101 和 IEC102 的配置页在较窄的窗口中也能操作。 / Toolbars, menus, side panels, and dialogs share their styling. IEC101 and IEC102 configuration panels adapt to narrower windows.

### Fixed / 修复

- 主入口启动失败弹窗关闭后，键盘焦点返回原启动按钮。 / Dismissing a launcher error restores keyboard focus to the launch button.
- Modbus 共用提示弹窗识别输入法组词，避免将选字时的回车当作提交。 / Shared Modbus prompts distinguish input-method composition from Enter-to-submit.

## [0.2.2] - 2026-12-09

### Highlights / 亮点

- 🧭 IEC 60870-5-101 与 102 主/子站四个新角色，启动器扩展到六组协议十二个角色。 / IEC 60870-5-101 and 102 master/slave simulators join the suite; the launcher grows to twelve roles across six protocol groups.
- ⏱️ IEC 104 主站新增定期召唤：按连接设置总召/计数量召唤周期，在线生效，保存后可立即召唤。 / The IEC 104 master gains periodic interrogation: per-connection GI and counter periods, applied live, with an optional immediate interrogation on save.

### Added / 新增

- IEC 60870-5-101 master and slave simulators with FT1.2 link layer, TCP and serial transport, general interrogation, control and clock sync. / 新增 IEC 60870-5-101 主站与子站，含 FT1.2 链路、TCP 与串口传输、总召唤、遥控和时钟同步。
- IEC 60870-5-102 master and slave simulators with integrated-total interrogation, counter freeze and sequence handling. / 新增 IEC 60870-5-102 主站与子站，支持累计量召唤、冻结与顺序号处理。
- The launcher now shows twelve roles across six protocol groups. / 启动器角色从八个扩展到十二个，共六组协议。
- IEC 104 master toolbar "Auto GI" button and Commands → "Periodic interrogation settings…": per-connection GI / counter interrogation periods (1–86400 s, 0 = off) applied live without reconnecting; "Save & Send GI Now" interrogates immediately; the connection tree shows a period badge. / IEC 104 主站工具栏「定期总召」按钮与召唤菜单「定期召唤设置…」：按连接设置总召/计数量召唤周期（1–86400 秒，0 关闭），在线修改无需断开；「保存并立即总召」保存后即刻发送 GI；连接树显示周期徽标。

### Changed / 变更

- Suite version is 0.2.2; the lock file references the two new component repositories and their patches. / 套件版本升到 0.2.2，锁文件引用两个新组件仓库及其补丁。
- Bundled simulators share the SAIO version; source and patch identities remain available for diagnostics. / 内置模拟器统一使用 SAIO 版本，保留上游源码与补丁摘要用于诊断。
- Windows builds use one portable EXE with verified extraction, cache reuse and repair, preserving user projects; legacy NSIS installer scripts are retired. / Windows 改为单个便携 EXE，自动校验、解压及修复程序缓存，保留用户工程；旧 NSIS 安装脚本退役。
- WebView2 is a separate prerequisite; missing or outdated runtimes trigger a native download prompt. / WebView2 不随包携带；缺少或过旧时提示打开 SimLab 下载页面。

### Fixed / 修复

- Linux launcher `run-simlab.sh` lacked the 101/102 role cases, so the offline smoke test exited with "Unknown simulator role"; all twelve roles now dispatch. / linux 启动脚本 `run-simlab.sh` 缺 101/102 角色分支，离线 smoke 报 "Unknown simulator role" 退出；补齐十二个角色。
- Windows portable acceptance now asserts the twelve declared roles and exercises cache repair; the updated `test-windows-portable.ps1`, portable extractor and revalidation scripts ship together so CI checks match the built manifest. / Windows 便携包验收改为断言十二个角色并实测缓存修复；更新后的 `test-windows-portable.ps1`、便携解压器与复验脚本一同入库，CI 断言与构建产物一致。

- Launcher static check failed on missing `wailsjs` bindings: the generated `frontend/wailsjs` tree is now committed (as the component frontends already do), so `npm run build` no longer depends on a local generate step. / 启动器静态检查因缺少 `wailsjs` 绑定失败：生成的 `frontend/wailsjs` 改为入库（与各组件前端一致），`npm run build` 不再依赖本地生成步骤。
- Modbus shared-frontend `suiteAppearance.spec.ts` still imported the removed `src/simlab-ui` copies and lacked a localStorage mock: added the `simlab-ui` alias plus `tests/setup.ts`; 201 tests pass. / modbus 共享前端 `suiteAppearance.spec.ts` 仍导入已删除的 `src/simlab-ui` 副本且缺 localStorage mock：补 `simlab-ui` 别名与 `tests/setup.ts`，201 项测试通过。

### Tests / 测试

- Added `periodicInterrogation.spec.ts` covering live period updates, presets and immediate GI; fixed `suiteAppearance.spec.ts` stale `simlab-ui` imports and localStorage cleanup (152 frontend tests pass); `iec104sim-core` / `iec104master-app` backend suites pass; headless-browser run verified the full set-15s / turn-off flow with 9 assertions. / 新增 `periodicInterrogation.spec.ts` 覆盖在线改周期、预设与立即总召；修复 `suiteAppearance.spec.ts` 的 `simlab-ui` 旧导入与 localStorage 清理（前端 152 项测试通过）；后端两个 crate 测试全过；无头浏览器实测设置 15 秒与关闭全流程，9 项断言通过。

## [0.1.4] - 2026-11-05

### Highlights / 亮点

- Reliable Modbus discovery finds responding slave IDs and valid registers inside sparse address ranges. / 修复 Modbus 在线从站漏扫和不连续寄存器地址漏扫。
- Scan a chosen slave, review results, and add verified ranges as polling groups without duplicates. / 可指定从站扫描、查看结果，再将有效范围添加为轮询组，重复添加会跳过已有组。
- Protocol icons now carry `104`, `UA`, and `P` badges; Windows title bars follow the selected appearance. / 协议图标增加 `104`、`UA`、`P` 标注，Windows 标题栏跟随所选主题。

### Fixed / 修复

- Slave discovery sends numeric ID arrays to the WebView and recognizes device exception replies while excluding gateway delivery failures. / 从站扫描向界面传递数字 ID 数组，识别设备异常响应，并排除网关转发失败。
- Register discovery uses the chosen slave ID and splits rejected blocks to recover valid addresses; connection failures are shown explicitly. / 寄存器扫描使用指定从站 ID，将读取失败的地址块拆分以找出有效地址，并明确显示连接错误。
- Cancellation interrupts pending network reads; progress uses completed counts, and large result sets are paginated. / 中止扫描会打断等待中的网络读取，进度按已扫描数量计算，大量结果分页显示。
- Connection and polling settings can be edited from the context menu; menus close outside the tree or on Escape, and project reload preserves default-slave inheritance. / 右键可编辑连接和轮询设置，在树外点击或按 Escape 会关闭菜单，重新打开项目仍保留默认从站继承关系。
- Modbus dialogs retain edits while dragging and support explicit TLS 1.2/1.3 selection alongside certificate and server-name verification settings. / 修复 Modbus 弹窗拖动时意外关闭的问题，支持明确选择 TLS 1.2/1.3，并保留证书与服务器名称验证设置。

### Tests / 测试

- Add discovery, cancellation, task-event ordering, sparse-address, target-ID, pagination and duplicate-group regressions to the Modbus checks. / 新增扫描、中止、任务事件顺序、不连续地址、目标从站、分页和重复组回归测试，并接入发布前检查。
- Local verification passed 137 shared frontend tests, Go race tests, and real TCP discovery-to-polling browser flows. / 本地通过 137 项共享前端测试、Go 竞态测试，以及真实 TCP 从发现、扫描到轮询的浏览器流程。

### Validation limits / 验收边界

- Local cross-builds do not replace native Windows or physical serial-device acceptance. The release workflow builds and validates all four native targets before publishing. / 本地交叉构建不代替 Windows 原生界面和真实串口设备验收；发布流程在公开产物前构建并检查四个原生目标。

## [0.1.3] - 2026-11-05

### Highlights / 亮点

- Install eight industrial protocol simulators together and open each in its own window. / 一次安装八个工业协议模拟器，每个程序使用独立窗口。
- The launcher adapts to narrow and wide windows, with visible favorites and launch feedback. / 入口适配宽窄窗口，提供收藏和明确的启动反馈。
- Shared appearance controls reach the launcher, `ModbusMaster` and `IEC104Master`; the other six applications retain their existing controls. / 入口、`ModbusMaster` 和 `IEC104Master` 试点共享外观控件，其余六端保留原设置入口。
- Public source and a manual release pipeline provide four native build targets with package checksums. / 源码公开，手动发版流程提供四个原生构建目标及安装包校验值。

### Added / 新增

- Shared appearance contracts, status labels and error messages, with temporary suite language overrides that preserve standalone preferences. / 新增公共外观接口、状态标签和错误提示；套件语言使用临时覆盖，保留独立版偏好。
- Central toolchain lock and build receipts; collection and packaging reject stale or mismatched records. / 集中锁定工具链并记录构建信息，收集和打包拒绝过期或不匹配的记录。
- Manual release workflow validates source, builds macOS ARM/Intel, Windows x64 and Linux x64, then verifies all six archives before publication. / 手动发版流程检查源码，构建四个原生目标，并在发布前核验六份安装归档。

### Changed / 改进

- English-first Simulator All-in-One branding, bilingual launcher and responsive protocol cards with persistent favorites. / 统一 Simulator All-in-One 品牌，默认英文，支持双语入口、响应式协议卡片和持久收藏。
- Recursive shared-resource synchronization records content digests while retaining source, patch, payload-tree and signature checks. / 公共资源递归同步并记录摘要，保留源码、补丁、资源树和签名检查。

### Fixed / 修复

- Use Python 3.12.10 across native CI targets and a short Windows dependency workspace to avoid OpenSSL compiler path limits. / 原生 CI 统一使用 Python 3.12.10，Windows 依赖使用短路径目录，避免 OpenSSL 编译路径超限。

- Windows native menu integration and Modbus initial slave point address areas. / 修复 Windows 原生菜单集成和 Modbus 从站初始点位地址区配置。
- Appearance bindings remain available in both standalone and suite Wails builds; standalone methods reject suite configuration access. / Wails 独立版和套件构建均生成稳定的外观绑定，独立版拒绝访问套件配置。

### Validation limits / 验收边界

- macOS packages use ad-hoc signatures and are not notarized. Full GUI/protocol acceptance on every platform, macOS 13 hardware and offline first installation without WebView2 remain pending. / macOS 安装包使用 ad-hoc 签名，尚未公证；全平台完整窗口及协议验收、macOS 13 实机、无 WebView2 的断网首次安装仍待验证。
- Automated checks and the detailed historical evidence are described in `docs/implementation-status.md`. / 自动检查和历史验收证据见 `docs/implementation-status.md`。
