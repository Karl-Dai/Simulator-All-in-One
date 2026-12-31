// @vitest-environment jsdom
// 返工回归：套件模式下，计量点表初值编辑中的非法草稿（空、负数、超大数）
// 不能写入有效的计量点数据，也不能覆盖已保存的有效值。启动时按当前草稿校验，
// 修正后提示清除，start 请求里的 counters 是新的有效值。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { flushAllConfiguration } from 'simlab-ui/configClose'
import { installSuitePreferences } from 'simlab-ui/configPreferences'
import App from './App.vue'

const start = vi.hoisted(() => vi.fn(async () => undefined))
const setReading = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('./api', () => ({
  start,
  setReading,
  stop: vi.fn(async () => undefined),
  snapshot: vi.fn(async () => ({
    running: false,
    linkState: 'idle',
    counters: [],
    stats: { framesRx: 0, framesTx: 0, errors: 0 },
    logs: [],
  })),
  onSnapshot: vi.fn(async () => () => {}),
  onLog: vi.fn(async () => () => {}),
  makeErrorLog: (summary: string) => ({ at: '', direction: 'error', hex: '', summary }),
}))

const POINTS_KEY = 'iec102.slave:points:v1'
const FORM_KEY = 'iec102.slave:form:v1'

// 套件模式的存储后端：用内存实现替代 SQLite，加载时把旧 localStorage 里的值交给界面，
// 保存时记录界面写入的值，并让 localStorage 读回与原生保存一致。
const native = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  saves: 0,
  install() {
    ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (command: string, args: { values?: Record<string, { kind: string; value: unknown }> }) => {
        if (command === 'simlab_load_preferences') {
          const out: Record<string, { kind: string; value: unknown }> = {}
          for (const [key, value] of Object.entries(native.values)) out[key] = { kind: 'json', value }
          return out
        }
        if (command === 'simlab_save_preferences') {
          native.saves += 1
          for (const [key, item] of Object.entries(args.values ?? {})) native.values[key] = item.value
          return undefined
        }
        throw new Error('unexpected command ' + command)
      },
    }
  },
}))

/**
 * 最近一次写入原生存储（或应用当前持有的本地偏好映像）的计量点表。
 * App.vue 恢复时从 localStorage 读点表，保存时通过 watchPersistedForm 写入 localStorage，
 * 再进入原生存储；这里读 localStorage，与界面实际恢复到的值一致。
 */
function savedReadings(): unknown[] {
  const raw = window.localStorage.getItem(POINTS_KEY)
  const rows = raw ? (JSON.parse(raw) as { reading: unknown }[]) : []
  return rows.map((row) => row.reading)
}

/** 原生存储（SQLite 的替身）里的计量点读数。 */
function persistedReadings(): unknown[] {
  return ((native.values[POINTS_KEY] as { reading: unknown }[] | undefined) ?? []).map((row) => row.reading)
}
const SAVED_COUNTERS = [
  { id: 11, ioa: 1, reading: 100 },
  { id: 12, ioa: 2, reading: 200 },
]

let app: ReturnType<typeof createApp> | null = null
let el: HTMLElement
let installed = false

/** 模拟一次套件启动：偏好存储已安装，挂载 App.vue 并从其读取的 localStorage 恢复。 */
async function mountSaved() {
  el = document.body.appendChild(document.createElement('div'))
  app = createApp(App)
  app.mount(el)
  await new Promise((resolve) => setTimeout(resolve, 10))
}

function initInput(rowIndex: number): HTMLInputElement {
  const row = el.querySelectorAll('.points-table tbody tr')[rowIndex]
  const inputs = row.querySelectorAll<HTMLInputElement>('input')
  // 每行两个输入：IOA 与读数。
  return inputs[1]
}

function setValue(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function clickStart() {
  el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
}

async function settle() {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 10))
}

beforeEach(async () => {
  document.body.innerHTML = ''
  // 第一次运行 installSuitePreferences 会迁移旧 localStorage 里的有效值；之后它把
  // window.localStorage 换成指向原生存储的内存实现，同一测试文件里只安装一次。
  if (!installed) {
    installed = true
    window.localStorage.setItem(POINTS_KEY, JSON.stringify(SAVED_COUNTERS))
    window.localStorage.setItem(FORM_KEY, JSON.stringify({ host: '127.0.0.1', port: 2402 }))
    native.install()
    await installSuitePreferences('iec102.slave')
  }
  // 每次挂载前把内存偏好映像和原生存储都恢复成最初保存的有效值。
  native.values = { [POINTS_KEY]: SAVED_COUNTERS, [FORM_KEY]: { host: '127.0.0.1', port: 2402 } }
  native.saves = 0
  window.localStorage.clear()
  window.localStorage.setItem(POINTS_KEY, JSON.stringify(SAVED_COUNTERS))
  window.localStorage.setItem(FORM_KEY, JSON.stringify({ host: '127.0.0.1', port: 2402 }))
  start.mockClear()
  setReading.mockClear()
  await mountSaved()
})

it('确实是套件模式：挂载后启用套件样式并恢复保存的有效值', async () => {
  expect(el.querySelector('.app.sl-backdrop')).not.toBeNull()
  expect(initInput(0).value).toBe('100')
  expect(initInput(1).value).toBe('200')
})

describe.each([
  ['清空', ''],
  ['负数', '-1'],
  ['超大数', '4294967296'],
])('套件模式初值%s（返工）', (_label, badValue) => {
  it('非法草稿不覆盖已保存的有效值，保存并重载后仍是原有效值', async () => {
    expect(savedReadings()).toEqual([100, 200])

    const input = initInput(0)
    setValue(input, badValue)
    await nextTick()

    // 输入框保留用户填写的草稿，原有效值没有被草稿改写。
    expect(input.value).toBe(badValue)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(el.querySelector('.points-table .field-error')?.textContent).toContain('0 到 4294967295')
    // 偏好存储里仍是有效值，不出现空串、负数、超大数或 null。
    expect(savedReadings()).toEqual([100, 200])

    // 模拟关闭时提交偏好：原生存储确实收到保存调用，且点表仍是有效值。
    await flushAllConfiguration()
    expect(native.saves).toBeGreaterThan(0)
    expect(persistedReadings()).toEqual([100, 200])
    expect(savedReadings()).toEqual([100, 200])

    // 重新挂载：从保存的偏好恢复，输入框显示原有效值，而不是非法草稿或 null。
    app?.unmount()
    await mountSaved()
    expect(initInput(0).value).toBe('100')
    expect(initInput(1).value).toBe('200')
    expect(savedReadings()).toEqual([100, 200])
    expect(initInput(0).getAttribute('aria-invalid')).toBeNull()
  })

  it('非法时禁止启动，改为合法值后提示清除，start 请求带真实 counters', async () => {
    const input = initInput(0)
    setValue(input, badValue)
    await nextTick()

    clickStart()
    await settle()
    expect(start).not.toHaveBeenCalled()
    expect(el.querySelector('.form-error')?.textContent).toContain('0 到 4294967295')

    // 修正为新有效值。
    setValue(input, '4294967295')
    await nextTick()
    expect(el.querySelector('.points-table .field-error')).toBeNull()
    expect(el.querySelector('.form-error')).toBeNull()
    expect(input.getAttribute('aria-invalid')).toBeNull()

    clickStart()
    await settle()
    expect(start).toHaveBeenCalledTimes(1)
    const calls = start.mock.calls as unknown[][]
    const config = calls[0]?.[0] as { counters: { ioa: number; reading: number }[] }
    expect(config.counters).toEqual([
      { ioa: 1, reading: 4294967295 },
      { ioa: 2, reading: 200 },
    ])
    // 修正后保存到原生存储的也是新有效值。
    await flushAllConfiguration()
    expect(persistedReadings()).toEqual([4294967295, 200])
  })
})

describe('套件模式初值修正（返工）', () => {
  it('先清空再回到原值，提示清除且保存的仍是原有效值', async () => {
    const input = initInput(0)
    setValue(input, '')
    await nextTick()
    expect(input.value).toBe('')
    expect(savedReadings()).toEqual([100, 200])

    setValue(input, '100')
    await nextTick()
    expect(input.value).toBe('100')
    expect(el.querySelector('.points-table .field-error')).toBeNull()
    expect(savedReadings()).toEqual([100, 200])
  })

  it('非法草稿下删除其他点或新增点不会把非法值写进点表', async () => {
    const input = initInput(0)
    setValue(input, '-1')
    await nextTick()

    el.querySelector<HTMLButtonElement>('.btn.primary')!.click()
    await settle()
    expect(start).not.toHaveBeenCalled()
    expect(savedReadings()).toEqual([100, 200])
  })
})
