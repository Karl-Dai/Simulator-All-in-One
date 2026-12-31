// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { showAlert } from '@shared/composables/useDialog'
import { useI18n } from '@shared/i18n'
import HistoryPanel from '../src/components/HistoryPanel.vue'
import { masterContextKey } from '../src/inject'
import type { HistoryPointDto, HistoryTarget } from '../src/types'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@shared/composables/useDialog', () => ({ showAlert: vi.fn(async () => {}) }))

const point = (value: string): HistoryPointDto => ({
  source_timestamp: '2026-12-31T00:00:00Z', server_timestamp: null, value, status: 'Good', quality: 0,
})
const target = (node_id: string, display_name = node_id): HistoryTarget =>
  ({ connection_id: 'c1', node_id, display_name })

type Reply = { resolve: (points: HistoryPointDto[]) => void; reject: (error: Error) => void; nodeId: string }
let replies: Reply[] = []
let historyTarget: ReturnType<typeof ref<HistoryTarget | null>>
let wrapper: VueWrapper

function mountPanel(initial: HistoryTarget | null) {
  historyTarget = ref(initial)
  wrapper = mount(HistoryPanel, {
    global: {
      provide: { [masterContextKey as symbol]: { historyTarget } },
      stubs: { HistoryChart: true, EmptyState: true },
    },
  })
}

beforeEach(() => {
  useI18n().setLocale('zh-CN')
  replies = []
  vi.mocked(invoke).mockReset()
  vi.mocked(invoke).mockImplementation(((_cmd: string, args: { request: { node_id: string } }) =>
    new Promise((resolve, reject) => replies.push({ resolve, reject, nodeId: args.request.node_id }))) as never)
  vi.mocked(showAlert).mockClear()
})
afterEach(() => {
  wrapper?.unmount()
  vi.resetAllMocks()
})

it('ignores a late A reply after switching to B', async () => {
  mountPanel(target('A', '节点A'))
  await flushPromises()
  historyTarget.value = target('B', '节点B')
  await flushPromises()
  expect(replies.map(r => r.nodeId)).toEqual(['A', 'B'])
  replies[1].resolve([point('222')])
  await flushPromises()
  expect(wrapper.text()).toContain('节点B')
  expect(wrapper.text()).toContain('222')
  replies[0].resolve([point('111')])
  await flushPromises()
  expect(wrapper.text()).toContain('222')
  expect(wrapper.text()).not.toContain('111')
  expect(wrapper.get('.refresh-btn').attributes('disabled')).toBeUndefined()
  expect(wrapper.get('.refresh-btn').text()).not.toContain('加载中')
})

it('ignores a late A failure and does not show its alert', async () => {
  mountPanel(target('A'))
  await flushPromises()
  historyTarget.value = target('B')
  await flushPromises()
  replies[0].reject(new Error('old timeout'))
  await flushPromises()
  expect(wrapper.find('.error').exists()).toBe(false)
  expect(showAlert).not.toHaveBeenCalled()
  replies[1].resolve([point('222')])
  await flushPromises()
  expect(wrapper.text()).toContain('222')
})

it('drops the pending result and loading state when the target is cleared', async () => {
  mountPanel(target('A'))
  await flushPromises()
  expect(wrapper.get('.refresh-btn').attributes('disabled')).toBeDefined()
  historyTarget.value = null
  await flushPromises()
  replies[0].resolve([point('111')])
  await flushPromises()
  expect(wrapper.find('.history-panel table').exists()).toBe(false)
  expect(wrapper.find('.history-body').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('加载中')
  historyTarget.value = target('B')
  await flushPromises()
  expect(wrapper.text()).not.toContain('111')
  expect(wrapper.get('.refresh-btn').attributes('disabled')).toBeDefined()
  replies[1].resolve([point('222')])
  await flushPromises()
  expect(wrapper.text()).toContain('222')
})

it('shows an error only for the request that failed while current', async () => {
  mountPanel(target('A'))
  await flushPromises()
  replies[0].reject(new Error('current failure'))
  await flushPromises()
  expect(wrapper.get('.error').text()).toContain('current failure')
  expect(showAlert).toHaveBeenCalledWith('current failure')
})

it('invalidates the pending query when the mode changes', async () => {
  mountPanel(target('A'))
  await flushPromises()
  await wrapper.findAll('.chip')[1].trigger('click')
  await flushPromises()
  expect(replies).toHaveLength(2)
  replies[1].resolve([point('300')])
  await flushPromises()
  replies[0].resolve([point('100')])
  await flushPromises()
  expect(wrapper.text()).toContain('300')
  expect(wrapper.text()).not.toContain('100')
})
