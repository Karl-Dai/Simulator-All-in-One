import { afterEach, expect, test, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import App from './App.vue'
import { locale, type Settings, type Snapshot } from './bridge'

function setup(role: Settings['role']) {
  const settings: Settings = {
    role,
    config: { transport: 'tcp', host: '127.0.0.1', port: 14717, serial: '', baud: 9600, address: 2 },
    points: [{ controller: 1, unit: 1, device: 1, channel: 1, type: 30, status: 1, paramType: 2, value: 250 }]
  }
  const state: Snapshot = { running: false, connected: false, busy: false, tx: 0, rx: 0, errors: 0, logs: [], peer: '' }
  const api = {
    Settings: async () => settings,
    Snapshot: vi.fn(async () => ({ ...state })),
    Ports: vi.fn(async () => ['COM7']),
    Start: vi.fn(async () => { state.connected = state.running = true }),
    Stop: vi.fn(async () => { state.connected = state.running = false }),
    Query: vi.fn(async () => {}),
    SetPoints: vi.fn(async () => {}),
    Trigger: vi.fn(async () => settings.points.map(point => ({ ...point, status: 9 }))),
    ClearLog: vi.fn(async () => { state.logs = [] })
  }
  window.go = { ...window.go, fecbus: { App: api } }
  const wrapper = mount(App, { attachTo: document.body })
  onCleanup = () => wrapper.unmount()
  return { api, settings, state, wrapper }
}

let onCleanup: () => void
afterEach(() => {
  onCleanup()
  vi.useRealTimers()
  locale.value = 'zh-CN'
})

test('sends selected serial link, port, baud and slave address, then releases the controls', async () => {
  const { api, wrapper } = setup('master')
  await flushPromises()
  await wrapper.get('[name=port]').setValue('')
  await wrapper.get('[name=transport]').setValue('serial')
  await flushPromises()
  await wrapper.get('[name=baud]').setValue('19200')
  await wrapper.get('[name=address]').setValue('33')
  await wrapper.get('.connection').trigger('submit')
  await flushPromises()
  expect(api.Ports).toHaveBeenCalledOnce()
  expect(api.Start).toHaveBeenCalledWith(expect.objectContaining({ serial: 'COM7', baud: 19200, address: 33, port: 14717 }))
  expect(wrapper.get('.connection fieldset').attributes('disabled')).toBeDefined()
  await wrapper.get('.connection').trigger('submit')
  await flushPromises()
  expect(api.Stop).toHaveBeenCalledOnce()
  expect(wrapper.get('.connection fieldset').attributes('disabled')).toBeUndefined()
})

test('builds scoped requests and little-endian event filters with binary dates', async () => {
  const { api, state, wrapper } = setup('master')
  state.connected = true
  await flushPromises()
  const send = async (request: number[]) => {
    await wrapper.get('.editor').trigger('submit')
    await flushPromises()
    expect(api.Query).toHaveBeenLastCalledWith(request)
  }
  await send([0x22])
  await wrapper.get('[name=depth]').setValue('2')
  await wrapper.get('[name=unit]').setValue('5')
  await send([0x22, 1, 5])
  await wrapper.get('[name=function]').setValue('37')
  await send([0x25, 1, 5, 1, 1])
  await wrapper.get('[name=function]').setValue('41')
  await send([0x29, 0, 0, 0])
  await wrapper.get('[name=function]').setValue('42')
  await wrapper.get('[name=filter]').setValue('8')
  await wrapper.get('[name=eventCode]').setValue('258')
  await wrapper.get('[name=since]').setValue('2026-12-25')
  await send([0x2A, 8, 2, 1, 26, 12, 25])
  await wrapper.get('[name=function]').setValue('43')
  await send([0x2B, 8])
})

test('polling skips busy cycles and stops after disconnect', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  await wrapper.get('[role=switch]').setValue(true)
  await flushPromises()
  expect(api.Query).toHaveBeenCalledOnce()
  state.busy = true
  await vi.advanceTimersByTimeAsync(2000)
  expect(api.Query).toHaveBeenCalledOnce()
  state.busy = false
  await vi.advanceTimersByTimeAsync(2000)
  expect(api.Query).toHaveBeenCalledTimes(2)
  state.connected = false
  await vi.advanceTimersByTimeAsync(2400)
  expect(api.Query).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[role=switch]').attributes('aria-checked')).toBe('false')
})

test('slave creates another device, applies edits and triggers an offline event', async () => {
  const { api, wrapper } = setup('slave')
  await flushPromises()
  await wrapper.get('[aria-label="添加测点"]').trigger('click')
  expect((wrapper.get('[name=device]').element as HTMLInputElement).value).toBe('2')
  await wrapper.get('[aria-label="删除测点"]').trigger('click')
  await wrapper.get('[name=value]').setValue('381')
  api.SetPoints.mockRejectedValueOnce(new Error('database busy'))
  await wrapper.get('#trigger').trigger('click')
  await flushPromises()
  expect(api.Trigger).not.toHaveBeenCalled()
  expect(wrapper.get('[role=alert]').text()).toContain('database busy')
  await wrapper.get('#trigger').trigger('click')
  await flushPromises()
  expect(api.SetPoints).toHaveBeenCalledWith([expect.objectContaining({ value: 381 })])
  expect(api.Trigger).toHaveBeenCalledWith(0, 3, false)
  expect(wrapper.get('.preview').text()).toContain('报警')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

test('logs show summaries and raw frames, can be filtered and cleared', async () => {
  const { api, state, wrapper } = setup('master')
  state.logs = [
    { id: 1, time: '00:01:01', dir: 'TX', hex: '7E 00', summary: 'sent' },
    { id: 2, time: '00:01:02', dir: 'ERR', hex: '', summary: 'timeout' },
    { id: 3, time: '00:01:03', dir: 'INFO', hex: '', summary: 'Event 3', eventCode: 3, status: 9 }
  ]
  locale.value = 'en'
  await flushPromises()
  expect(wrapper.text()).toContain('FECbus Master')
  expect(wrapper.text()).toContain('7E 00')
  expect(wrapper.text()).toContain('Fire alarm · Auto · Alarm')
  await wrapper.get('[aria-label="Filter traffic"]').setValue('ERR')
  expect(wrapper.text()).not.toContain('7E 00')
  expect(wrapper.text()).toContain('timeout')
  await wrapper.get('[aria-label="Clear log"]').trigger('click')
  await flushPromises()
  expect(api.ClearLog).toHaveBeenCalledOnce()
  expect(wrapper.text()).not.toContain('timeout')
})

test('raw limits follow parameter signedness', async () => {
  const { wrapper } = setup('slave')
  await flushPromises()
  const input = wrapper.get('[name=value]')
  const valid = () => (input.element as HTMLInputElement).checkValidity()
  await input.setValue('-123')
  expect(valid()).toBe(true)
  await wrapper.get('[name=paramType]').setValue('17')
  expect(valid()).toBe(false)
  await input.setValue('65535')
  expect(valid()).toBe(true)
  await wrapper.get('[name=paramType]').setValue('12')
  expect(valid()).toBe(false)
})

test('master snapshot failure marks status unknown and the next successful poll recovers it', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('已连接')
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot timeout')
  expect(wrapper.get('.topbar').text()).toContain('状态未知')
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('.topbar').text()).toContain('已连接')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

test('poll success keeps the error of a failed user action visible', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  api.Query.mockRejectedValueOnce(new Error('query failed'))
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  await vi.advanceTimersByTimeAsync(600)
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  expect(wrapper.get('.topbar').text()).toContain('已连接')
})

test('a child refresh after a failed poll clears the poll error but keeps the action error', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot timeout')
  api.Query.mockRejectedValueOnce(new Error('query failed'))
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  // The next query succeeds; its refresh event must clear the old poll error.
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.get('.topbar').text()).toContain('已连接')
})

test('a bare child refresh clears an old poll failure and keeps an action failure', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot timeout')
  // Simulate the child emitting refresh with no argument while an action error is visible.
  api.Query.mockRejectedValueOnce(new Error('query failed'))
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  const child = wrapper.findComponent({ name: 'MasterQuery' })
  await child.vm.$emit('refresh')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  // A later poll failure must not erase the visible action error while the poll stays failed.
  api.Snapshot.mockRejectedValueOnce(new Error('second timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  // Once the action is dismissed, the remaining poll failure is visible.
  await wrapper.get('[role=alert] button').trigger('click')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

test('a retried action clears its own error after a poll failure is still pending', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  api.Query.mockRejectedValueOnce(new Error('query failed'))
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('query failed')
  // A later successful action refreshes the view, which also clears the poll error.
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.get('.topbar').text()).toContain('已连接')
})

test('an older poll failure cannot overwrite the result of a newer refresh', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  let fail!: (reason: Error) => void
  let pass!: () => void
  api.Snapshot.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  await vi.advanceTimersByTimeAsync(300)
  api.Snapshot.mockImplementationOnce(() => new Promise<Snapshot>(resolve => { pass = () => resolve({ ...state }) }))
  await wrapper.get('.editor').trigger('submit')
  // The action refresh succeeds first. The older poll failure arrives afterwards and must be ignored.
  pass()
  await flushPromises()
  fail(new Error('old poll timeout'))
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.get('.topbar').text()).not.toContain('状态未知')
})

test('the latest request decides the snapshot even when an older response arrives late', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  let resolvePoll!: () => void
  api.Snapshot.mockImplementationOnce(() => new Promise<Snapshot>(resolve => { resolvePoll = () => resolve({ ...state }) }))
  await vi.advanceTimersByTimeAsync(300)
  // User disconnects; the snapshot taken after Stop is newer than the pending poll.
  state.connected = state.running = false
  await wrapper.get('.connection').trigger('submit')
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('未连接')
  resolvePoll()
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('未连接')
})

test('a stale poll response does not overwrite the snapshot from a newer action', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  let resolvePoll!: () => void
  api.Snapshot.mockImplementationOnce(() => new Promise<Snapshot>(resolve => { resolvePoll = () => resolve({ ...state }) }))
  await vi.advanceTimersByTimeAsync(300)
  state.connected = state.running = false
  await wrapper.get('.connection').trigger('submit')
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('未连接')
  resolvePoll()
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('未连接')
})

test('a slave refresh event recovers after a failed poll while an old poll failure is pending', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('slave')
  state.running = state.connected = true
  await flushPromises()
  api.Snapshot.mockRejectedValueOnce(new Error('poll timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('.topbar').text()).toContain('状态未知')
  const child = wrapper.findComponent({ name: 'SlavePoints' })
  await child.vm.$emit('refresh')
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('已连接')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})

test('slave snapshot failure reports status unknown until the next poll recovers', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('slave')
  state.running = true
  await flushPromises()
  expect(wrapper.get('.topbar').text()).toContain('监听中')
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot timeout'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot timeout')
  expect(wrapper.get('.topbar').text()).toContain('状态未知')
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('.topbar').text()).toContain('监听中')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  // A connected slave returns to live data on the next poll rather than staying offline.
  state.connected = true
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('.topbar').text()).toContain('已连接')
})

test('an action whose follow-up snapshot fails still shows that failure', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, state, wrapper } = setup('master')
  state.connected = state.running = true
  await flushPromises()
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot after stop failed'))
  await wrapper.get('.connection').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot after stop failed')
  expect(wrapper.get('.topbar').text()).toContain('状态未知')
})
