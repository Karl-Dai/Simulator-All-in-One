<p align="center">
  <a href="components/iec104/README_CN.md"><img src="assets/roles/iec104.master/icon.svg" width="34" alt="IEC 104" /></a>
  <a href="components/iec101/README.md"><img src="assets/roles/iec101.master/icon.svg" width="34" alt="IEC 101" /></a>
  <a href="components/iec102/README.md"><img src="assets/roles/iec102.master/icon.svg" width="34" alt="IEC 102" /></a>
  <a href="components/modbus/README_CN.md"><img src="assets/roles/modbus.master/icon.svg" width="34" alt="Modbus" /></a>
  <a href="components/pmu/README_CN.md"><img src="assets/roles/pmu.master/icon.svg" width="34" alt="PMU" /></a>
  <a href="components/opcua/README_CN.md"><img src="assets/roles/opcua.master/icon.svg" width="34" alt="OPC UA" /></a>
  <a href="components/fecbus/README.md"><img src="assets/roles/fecbus.master/icon.svg" width="34" alt="FECbus" /></a>
</p>

<h1 align="center">Simulator All-in-One</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
  <br />
  <a href="#下载">下载</a> · <a href="#本机联调">本机联调</a> · <a href="#协议与组件">协议与组件</a> · <a href="#开发与构建">源码构建</a>
</p>

用 **SAIO** 在一台电脑上联调工业协议。在子站修改测点，在主站核对数值和报文。各角色独立运行，关闭启动器后仍可继续联调。

**[下载 v0.3.0](#下载)** 可使用 6 种协议、12 个角色。**[从源码构建](#开发与构建)** 可使用全部 7 种协议、14 个角色，包含新增的 [FECbus](#fecbus) 主站和从站。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/launcher-zh-dark.png" />
  <img src="docs/images/launcher-zh-light.png" alt="源码版 SAIO 启动器，七组协议共十四个角色，底部为 FECbus 主站和从站" width="1120" />
</picture>

*源码版启动器。点击星标可收藏角色，在「设置」中可切换中英文及明暗主题。*

## 下载

| 平台 | 下载包 | 运行要求 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-arm64.dmg) · [ZIP](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-arm64.zip) | macOS 13 或更高版本 |
| macOS · Intel | [DMG](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-amd64.dmg) · [ZIP](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-amd64.zip) | macOS 13 或更高版本 |
| Windows · x64 | [便携 EXE](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_windows-amd64-portable.exe) | [Microsoft Edge WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) |
| Linux · x64 | [自解压 .run](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_linux-amd64.run) | glibc 2.35+，以 Ubuntu 22.04 为基线 |

[发布说明](https://github.com/Karl-Dai/Simulator-All-in-One/releases/tag/v0.3.0) · [SHA256 校验值](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SHA256SUMS) · [构建结果](https://github.com/Karl-Dai/Simulator-All-in-One/actions/runs/48526761033) · [更新日志](CHANGELOG.md)

<details>
<summary><strong>macOS、Windows 和 Linux 安装与更新</strong></summary>

下载后对照 `SHA256SUMS` 核验文件。每个包都包含启动器和该版本的全部模拟器。升级时下载新版套件即可。

- **macOS** — 打开 DMG 或解压 ZIP，将 **Simulator All-in-One.app** 拖入「应用程序」。应用使用临时签名，尚未经过 Apple 公证。如系统阻止打开，可在「系统设置 → 隐私与安全性」中查看提示。
- **Windows** — 双击 EXE 运行。程序校验后缓存在 `%LOCALAPPDATA%\SAIO\portable`。如提示缺少 WebView2，请单独安装运行时。离线电脑可从其他电脑拷入 x64 离线安装包。
- **Linux** — 在下载目录执行以下命令。包内包含 GTK3 和 WebKitGTK 4.1，主机需有图形桌面和兼容的显卡驱动。

```sh
chmod +x SAIO_0.3.0_linux-amd64.run
./SAIO_0.3.0_linux-amd64.run
```

</details>

## 本机联调

**用 IEC 104 读取一个遥信点。** 下载版 v0.3.0 即可完成，无需连接外部设备。

1. 在启动器打开 **IEC 60870-5-104 → 子站**。新建服务器，监听 `127.0.0.1:2404`，公共地址（CA）设为 `1`。
2. 选中新建的站。默认点表为空，点击「批量添加点位」，选择「单点 (SP)」，将信息对象地址（IOA）设为 `1`。
3. 回到启动器打开 **主站**。新建连接，填写相同的 IP、端口和公共地址，点击「连接」。
4. 选择「召唤 → 总召唤」，指定 CA `1`。在主站表格找到 IOA `1`，核对子站和主站显示的值与品质。

主站连接成功后不会自动总召唤。若表格为空，请检查子站是否已添加点位，以及总召唤时选中的公共地址。详见 [IEC 104 图文教程](components/iec104/README_CN.md)。

## 协议与组件

| 协议 | 角色 | 联调内容 |
| --- | --- | --- |
| [IEC 60870-5-104](components/iec104/README_CN.md) | 主站 / 子站 | 多站总召唤、遥控应答 |
| [IEC 60870-5-101](components/iec101/README.md) | 主站 / 子站 | 串口或 TCP 远动通信 |
| [IEC 60870-5-102](components/iec102/README.md) | 计量中心 / 子站 | 电能累计量召唤、冻结 |
| [Modbus](components/modbus/README_CN.md) | 主站 / 从站 | 寄存器探测、线圈和保持寄存器轮询 |
| [PMU V2 / V3](components/pmu/README_CN.md) | 主站 / 子站 | 同步相量数据发送与接收 |
| [OPC UA](components/opcua/README_CN.md) | 客户端 / 服务端 | 节点浏览、变量仿真与订阅 |
| [FECbus](components/fecbus/README.md) | 主站 / 从站 | 探测器参量查询、火警通告与确认 · **仅源码版** |

### FECbus

请在隔离测试环境使用，切勿接入在役消防系统。

1. 从站选择「TCP 透传」，在 `127.0.0.1:14717` 开始监听。主站连接同一地址和端口，从站地址填 `2`。
2. 主站用 `0x25` 查询测点 `1 / 1 / 1 / 1`。默认感温探测器返回 `type=2 raw=250`，即 **25.0 °C**。
3. 从站选择「火警」，勾选「同时主动通告主站」，点击「生成事件」。主站收到事件 `3` 并确认。再用 `0x22` 查询，状态字由 `0x0001` 变为 `0x0009`。

<details>
<summary><strong>查看本机 TCP 联调的主站通信记录</strong></summary>

<img src="docs/images/fecbus-master-zh.png" alt="FECbus 主站收到温度原始值 250，确认火警事件后读回状态字 0x0009" width="1120" />

</details>

模拟器实现了 GB 4717—2024《火灾报警控制器》附录 C 的部分功能，支持串口和 TCP 透传。暂不支持 CAN，尚未验证实体设备兼容性。详见[协议来源与实现约定](components/fecbus/README.md#协议来源)和[支持的功能码](components/fecbus/README.md#支持范围)。

## 配置与工程

SAIO 沿用原 SimLab Desktop 的 `SimLab` 数据目录。启动器和各角色共用 `saio.db`。重新打开窗口会恢复配置，连接和监听保持停止。

| 平台 | 默认数据目录 |
| --- | --- |
| macOS | `~/Library/Application Support/SimLab` |
| Windows | `%APPDATA%\SimLab` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/SimLab` |

可将 `SIMLAB_DATA_DIR` 设为绝对路径，独立存放测试配置。备份前先退出启动器和全部模拟器，再复制整个目录。支持工程导出的角色使用 `.saioproj` 保存工程副本。外部证书和回放文件需另行备份。

FECbus 在连接或监听成功后保存连接参数。从站点击「应用全部测点」保存修改。单独生成事件只改变运行状态。详见[配置保存说明](docs/configuration-storage.md)和[存储格式](storage/CONTRACT.md)。

## 开发与构建

[启动器前端](frontend/)、[协议组件](components/)和[共享界面](ui/)都在本仓库中。[components.json](components.json) 列出了各角色及其可执行文件。

请在目标操作系统和架构上使用干净的工作区构建。按 [toolchain.lock.json](toolchain.lock.json) 安装指定版本的工具并加入 `PATH`。平台依赖的完整清单见[原生构建工作流](.github/workflows/build-suite.yml)。

- **macOS** — 安装 Xcode Command Line Tools。
- **Windows** — 安装 Visual Studio C++ 工具、Git Bash 和 MinGW 的 `windres.exe`。建议使用较短的构建路径，避免编译 OpenSSL 时路径过长。
- **Linux** — 使用 Ubuntu 22.04 x64，安装 GTK3 和 WebKitGTK 4.1 开发包。

```sh
git clone https://github.com/Karl-Dai/Simulator-All-in-One.git
cd Simulator-All-in-One
go install github.com/wailsapp/wails/v2/cmd/wails@v2.14.0
python3 scripts/toolchain.py check
python3 scripts/suite.py build
python3 scripts/suite.py collect
python3 scripts/suite.py verify
```

Windows 上可用 `python` 调用指定版本的解释器。Linux 打包前还需收集运行时依赖。

```sh
# 仅 Linux x64
python3 packaging/linux/runtime.py prepare dist/staging/linux-amd64
```

在构建机上执行 `python3 scripts/suite.py package`，产物位于 `dist/packages/`。

<details>
<summary><strong>本地检查与 GitHub Actions</strong></summary>

```sh
go test -race ./internal/suite
go vet ./internal/suite
python3 -m unittest discover -s scripts/tests -v
(cd frontend && npm ci && npm test && npm run build)
(cd components/fecbus/frontend && npm ci && npm test && npm run build)
```

TCP 和虚拟串口测试见 [FECbus 开发测试](components/fecbus/README.md#开发测试)。工作流需手动触发。[Validate](https://github.com/Karl-Dai/Simulator-All-in-One/actions/workflows/validate.yml) 检查源码和打包脚本，[Build](https://github.com/Karl-Dai/Simulator-All-in-One/actions/workflows/build-suite.yml) 构建原生套件，[Release](.github/workflows/release.yml) 发布指定标签的版本。

</details>

[存储验证记录](storage/VALIDATION.md) · [打包脚本](packaging/) · [反馈问题](https://github.com/Karl-Dai/Simulator-All-in-One/issues)
