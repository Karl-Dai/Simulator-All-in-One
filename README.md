<p align="center">
  <a href="components/iec104/README.md"><img src="assets/roles/iec104.master/icon.svg" width="34" alt="IEC 104" /></a>
  <a href="components/iec101/README.md"><img src="assets/roles/iec101.master/icon.svg" width="34" alt="IEC 101" /></a>
  <a href="components/iec102/README.md"><img src="assets/roles/iec102.master/icon.svg" width="34" alt="IEC 102" /></a>
  <a href="components/modbus/README.md"><img src="assets/roles/modbus.master/icon.svg" width="34" alt="Modbus" /></a>
  <a href="components/pmu/README.md"><img src="assets/roles/pmu.master/icon.svg" width="34" alt="PMU" /></a>
  <a href="components/opcua/README.md"><img src="assets/roles/opcua.master/icon.svg" width="34" alt="OPC UA" /></a>
  <a href="components/fecbus/README.md"><img src="assets/roles/fecbus.master/icon.svg" width="34" alt="FECbus" /></a>
</p>

<h1 align="center">Simulator All-in-One</h1>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
  <br />
  <a href="#download">Download</a> · <a href="#first-test">First test</a> · <a href="#protocols">Protocols</a> · <a href="#development">Build</a>
</p>

Run both ends of an industrial protocol on one computer with **SAIO**. Change a point on the slave and inspect the value and frames on the master. Both windows stay open when you close the launcher.

**[Download v0.3.0](#download)** for 6 protocols and 12 roles. **[Build from source](#development)** for all 7 protocols and 14 roles, including [FECbus](#fecbus).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/launcher-dark.png" />
  <img src="docs/images/launcher-light.png" alt="SAIO built from source with seven protocol groups and fourteen roles, including the FECbus master and slave" width="1120" />
</picture>

*Source build. Star a role to add it to Favorites. Open Settings to change the language or theme.*

## Download

| Platform | Package | Requirements |
| --- | --- | --- |
| macOS · Apple silicon | [DMG](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-arm64.dmg) · [ZIP](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-arm64.zip) | macOS 13 or later |
| macOS · Intel | [DMG](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-amd64.dmg) · [ZIP](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_darwin-amd64.zip) | macOS 13 or later |
| Windows · x64 | [Portable EXE](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_windows-amd64-portable.exe) | [Microsoft Edge WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) |
| Linux · x64 | [Self-extracting .run](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SAIO_0.3.0_linux-amd64.run) | glibc 2.35+ · Ubuntu 22.04 baseline |

[Release notes](https://github.com/Karl-Dai/Simulator-All-in-One/releases/tag/v0.3.0) · [SHA256SUMS](https://github.com/Karl-Dai/Simulator-All-in-One/releases/download/v0.3.0/SHA256SUMS) · [Build results](https://github.com/Karl-Dai/Simulator-All-in-One/actions/runs/48526761033) · [Changelog](CHANGELOG.md)

<details>
<summary><strong>Install or update on macOS, Windows and Linux</strong></summary>

Check your download against `SHA256SUMS`. Each package includes the launcher and the simulators for that release. Update them together by downloading the next release.

- **macOS** — Open the DMG or unzip the archive, then drag **Simulator All-in-One.app** into Applications. The app uses an ad-hoc signature and has no Apple notarization. If macOS blocks it, review the warning in **System Settings → Privacy & Security**.
- **Windows** — Run the EXE directly. It verifies and caches the program under `%LOCALAPPDATA%\SAIO\portable`. If prompted, install WebView2 separately. For offline machines, transfer the x64 standalone runtime installer.
- **Linux** — Run the commands below from the download directory. The archive bundles GTK3 and WebKitGTK 4.1. You need a graphical session and compatible drivers.

```sh
chmod +x SAIO_0.3.0_linux-amd64.run
./SAIO_0.3.0_linux-amd64.run
```

</details>

## First test

**Read an IEC 104 point over loopback.** This works with v0.3.0 on one computer with no external equipment.

1. Open **IEC 60870-5-104 → Slave**. Create a server on `127.0.0.1:2404` with common address (CA) `1`.
2. Select the new station. Its point list starts empty. Use **Add Batch Points** to create a **Single Point (SP)** at information object address (IOA) `1`.
3. Open **Master** from the launcher. Create a connection using the same host, port and CA, then connect.
4. Select **Commands → General Interrogation** and choose CA `1`. Check that IOA `1` on the master shows the same value and quality as on the slave.

A new connection does not send an interrogation automatically. If the table is empty, check the slave’s point list and the CA selected in step 4. See the [illustrated IEC 104 guide](components/iec104/README.md).

## Protocols

| Protocol | Roles | What to try |
| --- | --- | --- |
| [IEC 60870-5-104](components/iec104/README.md) | Master / Slave | Interrogate multiple stations and inspect control responses |
| [IEC 60870-5-101](components/iec101/README.md) | Master / Slave | Test telecontrol over serial or TCP |
| [IEC 60870-5-102](components/iec102/README.md) | Metering center / Slave | Freeze counters and read integrated totals |
| [Modbus](components/modbus/README.md) | Master / Slave | Discover registers and poll coils or holding registers |
| [PMU V2 / V3](components/pmu/README.md) | Master / Substation | Stream and inspect synchrophasor data |
| [OPC UA](components/opcua/README.md) | Client / Server | Browse nodes and subscribe to simulated values |
| [FECbus](components/fecbus/README.md) | Master / Slave | Query detector readings and acknowledge alarms · **Source only** |

### FECbus

Use an isolated test environment. Keep the simulator disconnected from live fire protection systems.

1. Start the slave listener on `127.0.0.1:14717` using the TCP tunnel. Connect the master to slave address `2`.
2. Send `0x25` for point `1 / 1 / 1 / 1`. The default detector returns `type=2 raw=250`, or **25.0 °C**.
3. On the slave, select **Fire alarm**, enable **Also notify master** and trigger the event. The master acknowledges event `3`. Query `0x22` to see the status change from `0x0001` to `0x0009`.

<details>
<summary><strong>View the master traffic log from a local TCP test</strong></summary>

<img src="docs/images/fecbus-master.png" alt="FECbus master log showing raw value 250, the fire alarm acknowledgement and status 0x0009" width="1120" />

</details>

The simulator implements a subset of GB 4717—2024 Annex C over serial ports and a TCP tunnel. CAN is unsupported. Compatibility with physical equipment has yet to be verified. See [protocol sources and implementation assumptions](components/fecbus/README.md#协议来源) and the [supported functions](components/fecbus/README.md#支持范围) in Chinese.

## Settings and projects

SAIO retains the `SimLab` data folder from SimLab Desktop. The launcher and simulator roles share `saio.db`. Reopening a window restores settings and leaves connections and listeners stopped.

| Platform | Default data folder |
| --- | --- |
| macOS | `~/Library/Application Support/SimLab` |
| Windows | `%APPDATA%\SimLab` |
| Linux | `${XDG_CONFIG_HOME:-~/.config}/SimLab` |

Set `SIMLAB_DATA_DIR` to an absolute path for an isolated workspace. Close all simulator windows and the launcher before backing up the whole folder. Roles with project export use `.saioproj`. Back up external certificates and replay files separately.

FECbus saves connection settings on a successful start. Select **Apply all points** to save slave edits. Triggering an event alone changes only the live state. See the [storage contract](storage/CONTRACT.md).

## Development

This repository contains the [launcher](frontend/), [simulators](components/) and [shared UI](ui/). [components.json](components.json) lists the roles and their executables.

Build on the target OS and architecture from a clean checkout. Install the versions in [toolchain.lock.json](toolchain.lock.json) and put the tools on your `PATH`. The [native build workflow](.github/workflows/build-suite.yml) lists the platform dependencies.

- **macOS** — Xcode Command Line Tools.
- **Windows** — Visual Studio C++ tools, Git Bash and MinGW `windres.exe`. Use a short build path for vendored OpenSSL.
- **Linux** — Ubuntu 22.04 x64 with GTK3 and WebKitGTK 4.1 development packages.

```sh
git clone https://github.com/Karl-Dai/Simulator-All-in-One.git
cd Simulator-All-in-One
go install github.com/wailsapp/wails/v2/cmd/wails@v2.14.0
python3 scripts/toolchain.py check
python3 scripts/suite.py build
python3 scripts/suite.py collect
python3 scripts/suite.py verify
```

On Windows, use `python` for the locked interpreter. On Linux, prepare the bundled runtime before packaging.

```sh
# Linux x64 only
python3 packaging/linux/runtime.py prepare dist/staging/linux-amd64
```

Run `python3 scripts/suite.py package` on the build host. Packages go to `dist/packages/`.

<details>
<summary><strong>Local checks and GitHub Actions</strong></summary>

```sh
go test -race ./internal/suite
go vet ./internal/suite
python3 -m unittest discover -s scripts/tests -v
(cd frontend && npm ci && npm test && npm run build)
(cd components/fecbus/frontend && npm ci && npm test && npm run build)
```

See [FECbus tests](components/fecbus/README.md#开发测试) for the TCP and virtual serial tests. Workflows start manually. Run [Validate](https://github.com/Karl-Dai/Simulator-All-in-One/actions/workflows/validate.yml) for source and packaging checks, [Build](https://github.com/Karl-Dai/Simulator-All-in-One/actions/workflows/build-suite.yml) for native bundles and [Release](.github/workflows/release.yml) to publish a tagged version.

</details>

[Configuration guide](docs/configuration-storage.md) · [Storage tests](storage/VALIDATION.md) · [Packaging scripts](packaging/) · [Report an issue](https://github.com/Karl-Dai/Simulator-All-in-One/issues)
