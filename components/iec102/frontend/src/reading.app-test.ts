// @vitest-environment jsdom
// 第 7 项回归：IEC 102 子站读数必须是 0 到 4294967295 的整数，与 Rust 端
// CounterInit.reading / set_reading 的 u32 一致。初值、CSV、实时编辑三处
// 都要校验，无效输入留在字段里，旁边给出提示，不调用 setReading。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import App from './App.vue'

const setReading = vi.hoisted(() => vi.fn(async () => undefined))
// 默认停止状态，以便初值用例点击启动；实时编辑用例先改成运行状态。
const runtime = vi.hoisted(() => ({ running: false }))
const start = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('./api', () => ({
  start,
  setReading,
  stop: vi.fn(async () => undefined),
  snapshot: vi.fn(async () => ({
    get running() { return runtime.running },
    linkState: 'idle',
    counters: [{ ioa: 1, reading: 100, sequence: 0 }],
    stats: { framesRx: 0, framesTx: 0, errors: 0 },
    logs: [],
  })),
  onSnapshot: vi.fn(async () => () => {}),
  onLog: vi.fn(async () => () => {}),
  makeErrorLog: (summary: string) => ({ at: '', direction: 'error', hex: '', summary }),
}))

let app: ReturnType<typeof createApp> | null = null
let el: HTMLElement

async function mount(running: boolean) {
  runtime.running = running
  document.body.innerHTML = ''
  start.mockClear()
  setReading.mockClear()
  el = document.body.appendChild(document.createElement('div'))
  app = createApp(App)
  app.mount(el)
  await new Promise((resolve) => setTimeout(resolve, 10))
}

afterEach(() => {
  app?.unmount()
  app = null
})

/** 实时编辑用例需要运行状态：卸载后按运行状态重新挂载。 */
async function mountRunning() {
  app?.unmount()
  await mount(true)
}

beforeEach(async () => {
  await mount(false)
})

function setValue(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** jsdom 的 File 没有 text()，用一个带 text() 的伪文件走导入流程。 */
function pickCsv(content: string) {
  const fileInput = el.querySelector<HTMLInputElement>('.points-table input[type=file]')!
  Object.defineProperty(fileInput, 'files', {
    value: [{ name: 'test.csv', text: async () => content }],
    configurable: true,
  })
  fileInput.dispatchEvent(new Event('change', { bubbles: true }))
}

function liveInput(): HTMLInputElement {
  const input = el.querySelector<HTMLInputElement>('.value-input')
  if (!input) throw new Error('缺少实时读数输入框')
  return input
}

function initReadingInput(): HTMLInputElement {
  const inputs = el.querySelectorAll<HTMLInputElement>('.points-table tbody input')
  // 每行两个输入：IOA 与读数。
  return inputs[1]
}

describe('IEC 102 子站读数范围（第 7 项）', () => {
  it.each(['-1', '4294967296'])('实时编辑 %s 不调用 setReading，保留输入并提示', async (value) => {
    await mountRunning()
    const input = liveInput()
    setValue(input, value)
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(setReading).not.toHaveBeenCalled()
    expect(input.value).toBe(value)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const hint = el.querySelector('.data .field-error')
    expect(hint?.textContent).toContain('0 到 4294967295')
  })

  it('实时编辑改成合法值后清除提示并调用 setReading，成功立即更新显示', async () => {
    await mountRunning()
    const input = liveInput()
    setValue(input, '-1')
    await nextTick()
    expect(el.querySelector('.data .field-error')).not.toBeNull()

    setValue(input, '4294967295')
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(setReading).toHaveBeenCalledTimes(1)
    expect(setReading).toHaveBeenCalledWith(1, 4294967295)
    expect(el.querySelector('.data .field-error')).toBeNull()
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(liveInput().value).toBe('4294967295')
  })

  it('实时编辑 0 合法', async () => {
    await mountRunning()
    const input = liveInput()
    setValue(input, '0')
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(setReading).toHaveBeenCalledWith(1, 0)
  })

  it.each(['-1', '4294967296'])('初值输入 %s 后无法启动，字段旁提示并保留输入', async (value) => {
    const input = initReadingInput()
    setValue(input, value)
    await nextTick()

    expect(input.value).toBe(value)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(el.querySelector('.points-table .field-error')?.textContent).toContain('0 到 4294967295')

    el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(start).not.toHaveBeenCalled()
  })

  it('初值改为合法值后提示清除，启动请求带上真实 counters 值', async () => {
    const input = initReadingInput()
    setValue(input, '-1')
    await nextTick()
    setValue(input, '4294967295')
    await nextTick()
    expect(el.querySelector('.points-table .field-error')).toBeNull()
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(input.value).toBe('4294967295')

    el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(start).toHaveBeenCalledTimes(1)
    const calls = start.mock.calls as unknown[][]
    const config = calls[0]?.[0] as { counters: { ioa: number; reading: number }[] }
    expect(config.counters).toEqual([
      { ioa: 1, reading: 4294967295 },
      { ioa: 2, reading: 200 },
      { ioa: 3, reading: 300 },
    ])
  })

  it('初值非法时启动请求不会发出', async () => {
    const input = initReadingInput()
    setValue(input, '-1')
    await nextTick()
    el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(start).not.toHaveBeenCalled()
  })

  it('CSV 中超出 u32 范围的读数被拒绝，原计量点表不变', async () => {
    pickCsv('ioa,reading\n2,-1\n')
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()

    expect(el.querySelector('.form-error')?.textContent).toContain('0 到 4294967295')
    expect(el.querySelectorAll('.points-table tbody tr').length).toBe(3)
  })

  it('CSV 中 4294967296 与小数读数也被拒绝', async () => {
    pickCsv('ioa,reading\n2,4294967296\n3,1.5\n')
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()

    expect(el.querySelector('.form-error')?.textContent).toContain('0 到 4294967295')
    expect(el.querySelectorAll('.points-table tbody tr').length).toBe(3)
  })

  it('CSV 合法读数可以导入，边界值 4294967295 保留', async () => {
    pickCsv('ioa,reading\n2,0\n3,4294967295\n')
    await new Promise((resolve) => setTimeout(resolve, 20))
    await nextTick()

    expect(el.querySelector('.form-error')).toBeNull()
    const inputs = el.querySelectorAll<HTMLInputElement>('.points-table tbody input')
    expect(inputs.length).toBe(4)
    expect(inputs[1].value).toBe('0')
    expect(inputs[3].value).toBe('4294967295')
  })
})
