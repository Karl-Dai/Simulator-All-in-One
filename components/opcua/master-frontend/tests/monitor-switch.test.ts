// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { invoke } from '@tauri-apps/api/core'
import { dialogConfirm } from '@shared/composables/useDialog'
import App from '../src/App.vue'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }))

const node = (name: string) => ({
  node_id: 'ns=2;s=Temperature', display_name: name, data_type: 'Double',
  access_mode: 'Subscription', interval_ms: 500, value: '30', quality: 'Good',
  source_timestamp: null, server_timestamp: null, update_seq: 2, user_access_level: 0,
})
let wrapper: VueWrapper
let delayed: Promise<unknown> | undefined
const requests: unknown[] = []
async function select(index: number) {
  await wrapper.findAll('.conn-row')[index].trigger('click')
  await flushPromises()
}

beforeEach(async () => {
  requests.length = 0
  delayed = undefined
  vi.useFakeTimers()
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    switch (command) {
      case 'list_connections':
        return ['A', 'B'].map(id => ({ id, name: id, state: 'Connected' }))
      case 'list_groups':
      case 'get_polling_nodes': return []
      case 'get_persistence_status': return { enabled: true, error: null }
      case 'get_monitored_nodes_since': {
        const { connectionId, seq } = args as { connectionId: string; seq: number }
        requests.push([connectionId, seq])
        if (delayed) return delayed
        return { seq: 2, full: seq === 0, nodes: seq === 0 ? [node('sensor-' + connectionId)] : [] }
      }
      default: throw new Error(String(command))
    }
  })
  wrapper = mount(App, { global: { stubs: {
    Toolbar: true, ValuePanel: true, HistoryPanel: true, EventsPanel: true,
    LogPanel: true, MethodCallDialog: true,
  } } })
  await flushPromises()
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('keeps the baseline on reselect and reloads it when returning to a connection', async () => {
  await select(0)
  expect(wrapper.get('tbody').text()).toContain('sensor-A')
  await vi.advanceTimersByTimeAsync(500)
  await select(1)
  await select(0)
  expect(requests).toEqual([['A', 0], ['A', 2], ['B', 0], ['A', 0]])
  expect(wrapper.get('tbody').text()).toContain('sensor-A')
})

it('does not carry a checked node or an open removal prompt to another server', async () => {
  await wrapper.get('tbody input[type="checkbox"]').setValue(true)
  await wrapper.get('.head-action').trigger('click')
  await select(1)
  dialogConfirm()
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>('tbody input[type="checkbox"]').element.checked).toBe(false)
  expect(wrapper.find('.head-action').exists()).toBe(false)
  expect(vi.mocked(invoke).mock.calls.some(([cmd]) => cmd === 'remove_monitored_nodes')).toBe(false)
})

it('ignores a delayed A reply after A → B → A and avoids overlapping timer polls', async () => {
  let resolve!: (snapshot: unknown) => void
  delayed = new Promise(done => { resolve = done })
  await vi.advanceTimersByTimeAsync(1500)
  expect(requests).toHaveLength(2)
  delayed = undefined
  await select(1)
  await select(0)
  resolve({ seq: 9, full: true, nodes: [node('outdated')] })
  await flushPromises()
  expect(wrapper.get('tbody').text()).toContain('sensor-A')
  await vi.advanceTimersByTimeAsync(500)
  expect(requests.at(-1)).toEqual(['A', 2])
})
