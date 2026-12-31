import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import App from "./App.vue";
import type { Snapshot, SuiteAPI } from "./types";

let api: SuiteAPI;
let state: Snapshot;
const mounted: ReturnType<typeof mount>[] = [];
function render() {
  const app = mount(App);
  mounted.push(app);
  return app;
}

beforeEach(() => {
  state = {
    version: "0.1.0",
    platform: "darwin",
    architecture: "arm64",
    warning: "",
    preferences: {
      schemaVersion: 1,
      theme: "system",
      language: "zh-CN",
      favorites: [],
      recent: {},
    },
    roles: [
      ["iec104.master", "iec104", "主站", "IEC104Master"],
      ["iec104.slave", "iec104", "子站", "IEC104Slave"],
      ["iec101.master", "iec101", "主站", "IEC101Master"],
      ["iec101.slave", "iec101", "子站", "IEC101Slave"],
      ["iec102.master", "iec102", "主站", "IEC102Master"],
      ["iec102.slave", "iec102", "子站", "IEC102Slave"],
      ["modbus.master", "modbus", "主站", "ModbusMaster"],
      ["modbus.slave", "modbus", "从站", "ModbusSlave"],
      ["pmu.master", "pmu", "主站", "PmuSim"],
      ["pmu.sub", "pmu", "子站", "PmuSub"],
      ["opcua.master", "opcua", "客户端", "OPCUAMaster"],
      ["opcua.server", "opcua", "服务端", "OPCUAServer"],
      ["fecbus.master", "fecbus", "主站", "FECbusMaster"],
      ["fecbus.slave", "fecbus", "从站", "FECbusSlave"],
    ].map(([id, protocol, name, product]) => ({
      id,
      protocol,
      name,
      product,
      version: "1.0.0",
      ready: true,
      error: "",
    })),
  };
  api = {
    Snapshot: vi.fn(async () => state),
    Launch: vi.fn(async (id) => ({ id, pid: 123, warning: "" })),
    SetFavorite: vi.fn(async (id, favorite) => ({
      ...state.preferences,
      favorites: favorite ? [id] : [],
    })),
    SetTheme: vi.fn(async (theme) => ({ ...state.preferences, theme })),
    SetLanguage: vi.fn(async (language) => ({
      ...state.preferences,
      language,
    })),
  };
  window.go = { main: { App: api } };
});
afterEach(() => {
  mounted.splice(0).forEach((app) => app.unmount());
  delete window.go;
  vi.clearAllMocks();
});

describe("complete suite launcher", () => {
  it("shows every direct launch action and no component download flow", async () => {
    const app = render();
    await flushPromises();
    expect(app.findAll(".launch-button")).toHaveLength(14);
    expect(app.text()).toContain("7 种协议 · 14 个角色");
    expect(app.text()).toContain("14 / 14 已就绪");
    expect(app.findAll("a")).toHaveLength(0);
    await app.get('[aria-label="打开 Modbus 主站"]').trigger("click");
    await flushPromises();
    expect(api.Launch).toHaveBeenCalledWith("modbus.master");
    expect(app.text()).toContain("提交启动请求");
  });
  it.each([
    ["zh-CN", "打开 FECbus 主站", "打开 FECbus 从站", "消防设备状态与事件联调"],
    ["en", "Open FECbus Master", "Open FECbus Slave", "Fire equipment status & events"],
  ] as const)("launches the FECbus roles independently in %s", async (language, master, slave, purpose) => {
    state.preferences.language = language;
    const app = render();
    await flushPromises();
    const card = app.get('[data-protocol="fecbus"]');
    expect(card.text()).toContain(purpose);
    await card.get(`[aria-label="${master}"]`).trigger("click");
    await card.get(`[aria-label="${slave}"]`).trigger("click");
    await flushPromises();
    expect(api.Launch).toHaveBeenNthCalledWith(1, "fecbus.master");
    expect(api.Launch).toHaveBeenNthCalledWith(2, "fecbus.slave");
  });
  it("favorites filter only the chosen role", async () => {
    const app = render();
    await flushPromises();
    await app.get('[aria-label="收藏 OPC UA 服务端"]').trigger("click");
    await flushPromises();
    const nav = app.findAll("nav button")[1];
    await nav.trigger("click");
    expect(app.findAll(".protocol-card")).toHaveLength(1);
    expect(
      app.findAll(".role-row").filter((row) => row.isVisible()),
    ).toHaveLength(1);
    expect(app.get('[title="OPCUAServer"]').attributes("aria-label")).toBe("打开 OPC UA 服务端");
  });
  it("does not launch a missing or corrupt component", async () => {
    state.roles[0].ready = false;
    state.roles[0].error = "内置程序校验不匹配";
    const app = render();
    await flushPromises();
    await app.get('[aria-label="打开 IEC 60870-5-104 主站"]').trigger("click");
    await flushPromises();
    expect(api.Launch).not.toHaveBeenCalled();
    expect(app.get('[role="alertdialog"]').text()).toContain(
      "内置程序校验不匹配",
    );
  });
  it("surfaces backend failures and restores the launch action", async () => {
    vi.mocked(api.Launch).mockRejectedValueOnce(new Error("系统拒绝启动"));
    const app = render();
    await flushPromises();
    const button = app.get('[aria-label="打开 PMU 主站"]');
    await button.trigger("click");
    await flushPromises();
    expect(app.get('[role="alertdialog"]').text()).toContain("系统拒绝启动");
    expect(button.attributes("disabled")).toBeUndefined();
  });
  it("shows pending launch feedback, prevents duplicate requests and records recent use", async () => {
    let complete!: (value: { id: string; pid: number; warning: string }) => void;
    vi.mocked(api.Launch).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const app = render();
    await flushPromises();
    const button = app.get('[aria-label="打开 Modbus 主站"]');
    await button.trigger("click");
    expect(button.attributes("disabled")).toBeDefined();
    expect(button.attributes("aria-busy")).toBe("true");
    expect(button.text()).toContain("正在启动");
    await button.trigger("click");
    expect(api.Launch).toHaveBeenCalledTimes(1);
    complete({ id: "modbus.master", pid: 123, warning: "" });
    await flushPromises();
    expect(button.attributes("disabled")).toBeUndefined();
    expect(button.get(".role-status").text()).toBe("最近打开");
    expect(app.get('[aria-label="打开 Modbus 从站"]').get(".role-status").text()).toBe("已就绪");
  });
  it("prevents overlapping favorite writes and returns to an actionable empty state", async () => {
    let complete!: (value: Snapshot["preferences"]) => void;
    vi.mocked(api.SetFavorite).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const app = render();
    await flushPromises();
    const star = app.get('[aria-label="收藏 OPC UA 服务端"]');
    await star.trigger("click");
    await star.trigger("click");
    expect(api.SetFavorite).toHaveBeenCalledTimes(1);
    expect(star.attributes("disabled")).toBeDefined();
    complete({ ...state.preferences, favorites: ["opcua.server"] });
    await flushPromises();
    await app.findAll("nav button")[1].trigger("click");
    expect(app.findAll(".protocol-card")).toHaveLength(1);
    expect(app.findAll("nav button")[1].attributes("aria-current")).toBe("page");
    await app.get('[aria-label="取消收藏 OPC UA 服务端"]').trigger("click");
    await flushPromises();
    expect(app.find(".protocol-grid").exists()).toBe(false);
    expect(app.get(".empty-state").text()).toContain("浏览全部模拟器");
    await app.get(".empty-state button").trigger("click");
    expect(app.findAll(".launch-button")).toHaveLength(14);
  });
  it("refreshes role readiness without reverting a concurrent favorite change", async () => {
    const app = render();
    await flushPromises();
    const earlier = structuredClone(state);
    earlier.roles.find(role => role.id === "modbus.master")!.ready = false;
    let complete!: (value: Snapshot) => void;
    vi.mocked(api.Snapshot).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    await app.get(".readiness").trigger("click");
    await app.get('[aria-label="收藏 OPC UA 服务端"]').trigger("click");
    await flushPromises();
    complete(earlier);
    await flushPromises();
    expect(app.get('[aria-label="取消收藏 OPC UA 服务端"]')).toBeTruthy();
    expect(app.get(".readiness").text()).toContain("13 / 14");
  });
  it("persists the selected theme", async () => {
    const app = render();
    await flushPromises();
    await app.get(".about-link").trigger("click");
    const dark = app.findAll(".theme-options button")[2];
    await dark.trigger("click");
    await flushPromises();
    expect(api.SetTheme).toHaveBeenCalledWith("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
  it("keeps a completed theme change when an older favorite response arrives", async () => {
    let complete!: (value: Snapshot["preferences"]) => void;
    const oldPreferences = structuredClone(state.preferences);
    vi.mocked(api.SetFavorite).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const app = render();
    await flushPromises();
    await app.get('[aria-label="收藏 OPC UA 服务端"]').trigger("click");
    await app.get(".about-link").trigger("click");
    await app.findAll(".theme-options button")[2].trigger("click");
    await flushPromises();
    complete({ ...oldPreferences, favorites: ["opcua.server"] });
    await flushPromises();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(app.findAll(".theme-options button")[2].attributes("aria-pressed")).toBe("true");
    await app.findAll("nav button")[1].trigger("click");
    expect(app.findAll(".protocol-card")).toHaveLength(1);
  });
  it("shows pending language feedback and restores the control after a failure", async () => {
    let fail!: (reason: Error) => void;
    vi.mocked(api.SetLanguage).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const app = render();
    await flushPromises();
    await app.get(".about-link").trigger("click");
    const language = app.get(".lang-button");
    await language.trigger("click");
    await language.trigger("click");
    expect(api.SetLanguage).toHaveBeenCalledTimes(1);
    expect(language.attributes("disabled")).toBeDefined();
    expect(language.attributes("aria-busy")).toBe("true");
    fail(new Error("保存语言失败"));
    await flushPromises();
    expect(language.attributes("disabled")).toBeUndefined();
    expect(app.get('[role="alertdialog"]').text()).toContain("保存语言失败");
    await app.get(".error-backdrop").trigger("keydown", { key: "Escape" });
    expect(app.find('[role="alertdialog"]').exists()).toBe(false);
  });
  it("switches the interface language and persists it", async () => {
    const app = render();
    await flushPromises();
    await app.get(".about-link").trigger("click");
    await app.get(".lang-button").trigger("click");
    await flushPromises();
    expect(api.SetLanguage).toHaveBeenCalledWith("en");
    expect(app.text()).toContain("All Simulators");
    await app.findAll("nav button")[0].trigger("click");
    expect(app.get('[aria-label="Open Modbus Master"]')).toBeTruthy();
    await app.get(".about-link").trigger("click");
    await app.get(".lang-button").trigger("click");
    await flushPromises();
    expect(api.SetLanguage).toHaveBeenCalledWith("auto");
    await app.get(".lang-button").trigger("click");
    await flushPromises();
    expect(api.SetLanguage).toHaveBeenCalledWith("zh-CN");
    expect(app.text()).toContain("全部模拟器");
  });
  it("resolves auto language from the system locale", async () => {
    state.preferences.language = "auto";
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
    const app = render();
    await flushPromises();
    expect(app.text()).toContain("All Simulators");
    expect(document.documentElement.lang).toBe("en");
  });
  it("shows a save warning after a successful launch without recording recent use", async () => {
    vi.mocked(api.Launch).mockResolvedValueOnce({
      id: "modbus.master",
      pid: 123,
      warning: "应用已启动，但最近使用记录保存失败: disk full",
    });
    const app = render();
    await flushPromises();
    await app.get('[aria-label="打开 Modbus 主站"]').trigger("click");
    await flushPromises();
    const toast = app.get(".launcher-toast");
    expect(toast.classes()).toContain("sl-toast--warning");
    expect(toast.text()).toContain("应用已启动，但最近使用记录保存失败");
    expect(toast.text()).toContain("未写入");
    expect(toast.text()).not.toContain("本次运行");
    expect(
      app.get('[aria-label="打开 Modbus 主站"]').get(".role-status").text(),
    ).toBe("已就绪");
  });
  it("keeps a launch success toast in the success tone", async () => {
    const app = render();
    await flushPromises();
    await app.get('[aria-label="打开 Modbus 主站"]').trigger("click");
    await flushPromises();
    const toast = app.get(".launcher-toast");
    expect(toast.classes()).toContain("sl-toast--success");
    expect(toast.text()).toContain("提交启动请求");
  });
  it("shows preference storage failures as a dismissible banner without repeating toasts", async () => {
    state.warning = "无法恢复入口偏好，自动保存已停止: database is locked";
    const app = render();
    await flushPromises();
    const banner = app.get("[data-launcher-prefs-warning]");
    expect(banner.text()).toContain("无法恢复入口偏好");
    expect(banner.attributes("role")).toBe("alert");
    expect(app.find(".launcher-toast").exists()).toBe(false);
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.findAll(".launcher-toast")).toHaveLength(0);
    expect(app.get("[data-launcher-prefs-warning]").text()).toContain("无法恢复入口偏好");
    await app
      .get('[data-launcher-prefs-warning] .launcher-alert__close')
      .trigger("click");
    expect(app.find("[data-launcher-prefs-warning]").exists()).toBe(false);
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.find("[data-launcher-prefs-warning]").exists()).toBe(false);
    // A change in the backend warning re-enables the banner for the new problem.
    state.warning = "无法恢复入口偏好，自动保存已停止: read-only file system";
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.get("[data-launcher-prefs-warning]").text()).toContain("read-only");
    state.warning = "";
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.find("[data-launcher-prefs-warning]").exists()).toBe(false);
  });
  it("uses the backend preference warning verbatim and does not re-enable a dismissed banner for the same text", async () => {
    const warning = "无法恢复入口偏好，自动保存已停止: database is locked";
    state.warning = warning;
    const app = render();
    await flushPromises();
    expect(app.get("[data-launcher-prefs-warning] span").text()).toBe(warning);
    await app
      .get("[data-launcher-prefs-warning] .launcher-alert__close")
      .trigger("click");
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.find("[data-launcher-prefs-warning]").exists()).toBe(false);
    // Once the backend warning clears, a later reappearance shows the banner again.
    state.warning = "";
    await app.get(".readiness").trigger("click");
    await flushPromises();
    state.warning = warning;
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.get("[data-launcher-prefs-warning] span").text()).toBe(warning);
  });
  it("keeps the launch toast visible while a preference banner is shown", async () => {
    state.warning = "无法恢复入口偏好，自动保存已停止: database is locked";
    vi.mocked(api.Launch).mockResolvedValueOnce({
      id: "modbus.master",
      pid: 123,
      warning: "应用已启动，但最近使用记录保存失败: database is locked",
    });
    const app = render();
    await flushPromises();
    await app.get('[aria-label="打开 Modbus 主站"]').trigger("click");
    await flushPromises();
    expect(app.get(".launcher-toast").classes()).toContain("sl-toast--warning");
    expect(app.get(".launcher-toast").text()).toContain("最近使用记录保存失败");
    expect(app.get("[data-launcher-prefs-warning]").text()).toContain("无法恢复入口偏好");
    expect(app.get('[aria-label="打开 Modbus 主站"]').get(".role-status").text()).toBe("已就绪");
    await app.get(".readiness").trigger("click");
    await flushPromises();
    expect(app.get(".launcher-toast").text()).toContain("最近使用记录保存失败");
  });
  it("shows a success toast for a normal launch while a preference banner is shown", async () => {
    state.warning = "无法恢复入口偏好，自动保存已停止: database is locked";
    const app = render();
    await flushPromises();
    await app.get('[aria-label="打开 Modbus 主站"]').trigger("click");
    await flushPromises();
    expect(app.get(".launcher-toast").classes()).toContain("sl-toast--success");
    expect(app.get(".launcher-toast").text()).toContain("提交启动请求");
    expect(app.get("[data-launcher-prefs-warning]").text()).toContain("无法恢复入口偏好");
  });
  it("shows unknown version instead of a hard-coded fallback and updates once loaded", async () => {
    state.version = "";
    const app = render();
    await flushPromises();
    await app.get(".about-link").trigger("click");
    expect(app.get(".about-meta").text()).toContain("版本未知");
    expect(app.get(".about-meta").text()).not.toContain("0.1.4");
    expect(app.get(".about-meta").text()).not.toContain("v ·");
    state.version = "1.2.3";
    const replacement = render();
    await flushPromises();
    await replacement.get(".about-link").trigger("click");
    expect(replacement.get(".about-meta").text()).toContain("v1.2.3");
  });
});
