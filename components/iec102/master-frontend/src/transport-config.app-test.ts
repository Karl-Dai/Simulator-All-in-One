// @vitest-environment jsdom
// 第 3 项回归：切换到串口后，请求里的非活动 TCP 字段仍必须是合法 u16，否则
// Rust 端 TransportConfig 在判断 mode 前解析就失败。四种传输切换都要覆盖。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import App from './App.vue'

interface TransportDto {
  mode: string
  host: string
  port: unknown
  serialPort: string
  baudRate: unknown
  dataBits: unknown
  parity: string
  stopBits: unknown
}

// 模拟 Tauri 调用：vi.mock 被提升到模块顶部，工厂内不能引用文件里的普通常量。
const call = vi.hoisted(() => vi.fn(async (_config: unknown) => undefined))

vi.mock('./api', () => {
  const emptySnapshot = () => ({
    running: false,
    connected: false,
    linkState: 'idle',
    points: [],
    counters: [],
    stats: { framesRx: 0, framesTx: 0, errors: 0 },
    logs: [],
  })
  return {
    start: call,
    connect: call,
    setReading: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    snapshot: vi.fn(async () => emptySnapshot()),
    onSnapshot: vi.fn(async () => () => {}),
    onLog: vi.fn(async () => () => {}),
    makeErrorLog: (summary: string) => ({ at: '', direction: 'error', hex: '', summary }),
  }
})

async function mountApp() {
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  app.mount(el)
  await new Promise((resolve) => setTimeout(resolve, 10))
  return { app, el }
}

function setInput(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement>(selector)
  if (!input) throw new Error(`缺少输入框 ${selector}`)
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function clickSegment(el: HTMLElement, index: number) {
  el.querySelectorAll<HTMLButtonElement>('.seg button')[index].click()
}

/** 按 Rust 端 u16/u32/u8 的接受范围检查字段，模拟 serde 反序列化。 */
function assertRustTransport(t: TransportDto) {
  expect(typeof t.mode).toBe('string')
  expect(typeof t.host).toBe('string')
  expect(typeof t.serialPort).toBe('string')
  expect(Number.isInteger(t.port)).toBe(true)
  expect(t.port as number).toBeGreaterThanOrEqual(0)
  expect(t.port as number).toBeLessThanOrEqual(65535)
  expect(Number.isInteger(t.baudRate)).toBe(true)
  expect(t.baudRate as number).toBeGreaterThanOrEqual(0)
  expect(t.baudRate as number).toBeLessThanOrEqual(4294967295)
  expect(Number.isInteger(t.dataBits)).toBe(true)
  expect(t.dataBits as number).toBeGreaterThanOrEqual(0)
  expect(t.dataBits as number).toBeLessThanOrEqual(255)
  expect(Number.isInteger(t.stopBits)).toBe(true)
  expect(t.stopBits as number).toBeGreaterThanOrEqual(0)
  expect(t.stopBits as number).toBeLessThanOrEqual(255)
  expect(['none', 'odd', 'even']).toContain(t.parity)
}

function transportSent(): TransportDto {
  const config = call.mock.calls[0]?.[0] as { transport: TransportDto } | undefined
  if (!config) throw new Error('没有发出请求')
  return config.transport
}

function primaryClick(el: HTMLElement) {
  el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
}

let cleanup: (() => void) | null = null

beforeEach(() => {
  document.body.innerHTML = ''
  call.mockClear()
})

afterEach(() => {
  cleanup?.()
  cleanup = null
})

describe('传输模式切换后的请求参数（第 3 项）', () => {
  it('清空 TCP 端口切到串口后，提交合法的 TCP 默认端口与串口参数', async () => {
    const { app, el } = await mountApp()
    cleanup = () => app.unmount()

    setInput(el, 'aside.config #port', '')
    clickSegment(el, 1) // 串口
    await nextTick()
    setInput(el, 'aside.config #serial-port', '/dev/ttyUSB0')
    await nextTick()
    primaryClick(el)
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(call).toHaveBeenCalledTimes(1)
    const transport = transportSent()
    expect(transport).toMatchObject({
      mode: 'serial',
      serialPort: '/dev/ttyUSB0',
      baudRate: 9600,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
    })
    assertRustTransport(transport)
    // 用户填的串口名保留在表单里，仍可继续修改。
    expect(el.querySelector<HTMLInputElement>('aside.config #serial-port')!.value).toBe('/dev/ttyUSB0')
  })

  it('清空串口参数切回 TCP 后，提交合法的串口默认值', async () => {
    const { app, el } = await mountApp()
    cleanup = () => app.unmount()

    clickSegment(el, 1)
    await nextTick()
    setInput(el, 'aside.config #serial-port', '')
    setInput(el, 'aside.config #baud', '')
    await nextTick()
    clickSegment(el, 0) // TCP
    await nextTick()
    setInput(el, 'aside.config #host', '10.0.0.5')
    setInput(el, 'aside.config #port', '2500')
    await nextTick()
    primaryClick(el)
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(call).toHaveBeenCalledTimes(1)
    const transport = transportSent()
    expect(transport).toMatchObject({
      mode: 'tcp',
      host: '10.0.0.5',
      port: 2500,
      baudRate: 9600,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
    })
    assertRustTransport(transport)
  })

  it('切到串口时端口草稿不进入请求，保留的端口值仍是默认值', async () => {
    const { app, el } = await mountApp()
    cleanup = () => app.unmount()

    setInput(el, 'aside.config #port', '')
    clickSegment(el, 1)
    await nextTick()
    setInput(el, 'aside.config #serial-port', '/dev/ttyUSB0')
    setInput(el, 'aside.config #baud', '19200')
    await nextTick()
    primaryClick(el)
    await new Promise((resolve) => setTimeout(resolve, 10))

    // 端口草稿为空，请求里必须是合法默认端口，不能把 "" 发出去。
    const transport = transportSent()
    expect(transport.mode).toBe('serial')
    expect(transport.baudRate).toBe(19200)
    expect(transport.port).toBe(2402)
    assertRustTransport(transport)
  })

  it('切回 TCP 后不再显示串口输入，端口输入重新出现', async () => {
    const { app, el } = await mountApp()
    cleanup = () => app.unmount()

    setInput(el, 'aside.config #port', '')
    clickSegment(el, 1)
    await nextTick()
    expect(el.querySelector('aside.config #serial-port')).not.toBeNull()
    clickSegment(el, 0)
    await nextTick()
    expect(el.querySelector('aside.config #serial-port')).toBeNull()
    expect(el.querySelector('aside.config #port')).not.toBeNull()
  })
})
