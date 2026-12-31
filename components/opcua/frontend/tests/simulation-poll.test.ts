// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import App from '../src/App.vue'
import { useServerContext, type ServerContext } from '../src/inject'
import type { SimValuesResponse } from '../src/types'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }))

const data = (seq: number, value: string) => ({ seq, values: [{ node_id: 'n1', value }] })
const read = vi.fn<(seq: number) => Promise<SimValuesResponse>>()
let context: ServerContext
let wrapper: VueWrapper
let setState: (state: string) => void
beforeEach(async () => {
  vi.useFakeTimers()
  read.mockResolvedValue(data(8, 'initial'))
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'refresh_status') return { state: 'Running' }
    if (command === 'get_simulation_values_since') return read((args as { seq: number }).seq)
    if (command === 'refresh_address_space') return { folders: [], nodes: [] }
    return {}
  })
  vi.mocked(listen).mockImplementation(async (_, handler) => {
    setState = state => handler({ payload: { state } } as never)
    return () => {}
  })
  const probe = defineComponent({ setup() { context = useServerContext(); return () => null } })
  wrapper = mount(App, { global: { stubs: {
    Toolbar: true, AddressTree: true, PropertyEditor: true, NodeTable: probe, StatusBar: true, AppDialog: true,
  } } })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(500)
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('invalidates pending replies on restart and does not poll a stopped server', async () => {
  expect(context.currentValues.value.get('n1')).toBe('initial')
  let finish!: (response: SimValuesResponse) => void
  read.mockReturnValueOnce(new Promise(done => { finish = done }))
  await vi.advanceTimersByTimeAsync(1500)
  expect(read).toHaveBeenCalledTimes(2)
  setState('Stopped')
  await vi.advanceTimersByTimeAsync(1000)
  expect(read).toHaveBeenCalledTimes(2)
  expect(context.currentValues.value.size).toBe(0)
  setState('Running')
  read.mockResolvedValueOnce(data(1, 'new'))
  await vi.advanceTimersByTimeAsync(500)
  expect(read).toHaveBeenLastCalledWith(0)
  finish(data(10, 'stale'))
  await flushPromises()
  expect(context.currentValues.value.get('n1')).toBe('new')
  expect(context.lastSimSeq.value).toBe(1)
})

it('reloads the baseline after a sequence reset or project change', async () => {
  read.mockResolvedValueOnce({ seq: 1, values: [] }).mockResolvedValueOnce(data(1, 'new'))
  await vi.advanceTimersByTimeAsync(500)
  expect(read.mock.calls).toEqual([[0], [8], [0]])
  expect(context.currentValues.value.get('n1')).toBe('new')
  await context.refreshAll()
  expect(context.lastSimSeq.value).toBe(0)
  expect(context.currentValues.value.size).toBe(0)
})

it('polls after the first load fails and a manual retry succeeds, with one timer', async () => {
  wrapper.unmount()
  vi.useFakeTimers()
  const calls: string[] = []
  let failFirst = true
  read.mockReset()
  read.mockResolvedValue(data(1, 'after-retry'))
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    calls.push(command)
    if (command === 'refresh_status') {
      if (failFirst) { failFirst = false; throw new Error('backend not ready') }
      return { state: 'Running', node_count: 1, folder_count: 0, endpoint_url: '' }
    }
    if (command === 'get_simulation_values_since') return read((args as { seq: number }).seq)
    if (command === 'refresh_address_space') return { folders: [], nodes: [] }
    if (command === 'get_config') return {}
    throw new Error('unexpected ' + command)
  })
  vi.mocked(listen).mockResolvedValue(() => {})
  const probe = defineComponent({ setup() { context = useServerContext(); return () => null } })
  const ui = mount(App, { global: { stubs: {
    Toolbar: true, AddressTree: true, PropertyEditor: true, NodeTable: probe, StatusBar: true, AppDialog: true,
  } } })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(1000)
  expect(calls.filter(c => c === 'get_simulation_values_since')).toHaveLength(0)
  failFirst = false
  await context.refreshAll()
  await context.refreshAll()
  expect(calls.filter(c => c === 'get_simulation_values_since')).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(2500)
  expect(calls.filter(c => c === 'get_simulation_values_since')).toHaveLength(5)
  expect(context.currentValues.value.get('n1')).toBe('after-retry')
  ui.unmount()
  const afterUnmount = calls.length
  await vi.advanceTimersByTimeAsync(2000)
  expect(calls.length).toBe(afterUnmount)
})

it('does not install polling for a load that finishes after unmount', async () => {
  wrapper.unmount()
  vi.useFakeTimers()
  let finishStatus!: (status: unknown) => void
  const calls: string[] = []
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    calls.push(command)
    if (command === 'refresh_status') return new Promise(resolve => { finishStatus = resolve })
    if (command === 'get_simulation_values_since') return data(1, 'v')
    if (command === 'refresh_address_space') return { folders: [], nodes: [] }
    return {}
  })
  vi.mocked(listen).mockResolvedValue(() => {})
  const probe = defineComponent({ setup() { context = useServerContext(); return () => null } })
  const ui = mount(App, { global: { stubs: {
    Toolbar: true, AddressTree: true, PropertyEditor: true, NodeTable: probe, StatusBar: true, AppDialog: true,
  } } })
  await flushPromises()
  ui.unmount()
  finishStatus({ state: 'Running' })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(3000)
  expect(calls.filter(c => c === 'get_simulation_values_since')).toHaveLength(0)
})
