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
    ClearLog: vi.fn(async () => { state.logs = [] }),
    EnableConfigurationClose: vi.fn(async () => {}),
    ConfirmConfigurationClose: vi.fn(async () => {})
  }
  let close: () => void
  window.runtime = { EventsOn: (event, handler) => {
    expect(event).toBe('saio-before-close')
    close = handler
    return () => {}
  } }
  window.go = { ...window.go, fecbus: { App: api } }
  const wrapper = mount(App, { attachTo: document.body })
  onCleanup = () => wrapper.unmount()
  return { api, settings, state, wrapper, close: () => close() }
}

let onCleanup: () => void
afterEach(() => {
  onCleanup()
  document.body.inert = false
  document.body.removeAttribute('aria-busy')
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

test('a snapshot failure preserves applied edits and the unsaved draft', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { api, wrapper } = setup('slave')
  await flushPromises()
  await wrapper.get('[name=value]').setValue('600')
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  await wrapper.get('[name=device]').setValue('5')
  api.Snapshot.mockRejectedValueOnce(new Error('snapshot failed'))
  await vi.advanceTimersByTimeAsync(300)
  expect(wrapper.get('[role=alert]').text()).toContain('snapshot failed')
  await vi.advanceTimersByTimeAsync(300)
  expect((wrapper.get('[name=value]').element as HTMLInputElement).value).toBe('600')
  expect((wrapper.get('[name=device]').element as HTMLInputElement).value).toBe('5')
  expect(wrapper.get('.editor').text()).toContain('应用全部测点')
})

test('closing a draft requires explicit discard, including after a failed save', async () => {
  const { api, wrapper, close } = setup('slave')
  await flushPromises()
  expect(api.EnableConfigurationClose).toHaveBeenCalledOnce()
  await wrapper.get('[name=value]').setValue('501')
  close()
  await flushPromises()
  const dialog = () => document.querySelector('[role=alertdialog]')
  expect(dialog()?.textContent).toContain('测点修改尚未应用')
  dialog()!.querySelector<HTMLButtonElement>('footer button')!.click()
  await flushPromises()
  expect(dialog()).toBeNull()
  expect(api.SetPoints).not.toHaveBeenCalled()
  api.SetPoints.mockRejectedValueOnce(new Error('database busy'))
  await wrapper.get('.editor').trigger('submit')
  await flushPromises()
  close()
  await flushPromises()
  expect((wrapper.get('[name=value]').element as HTMLInputElement).value).toBe('501')
  expect(api.ConfirmConfigurationClose).not.toHaveBeenCalled()
  dialog()!.querySelector<HTMLButtonElement>('footer button:last-child')!.click()
  await flushPromises()
  expect(api.ConfirmConfigurationClose).toHaveBeenCalledOnce()
  expect(api.SetPoints).toHaveBeenCalledOnce()
})

test.each([true, false])('close waits for an explicit apply to succeed (success=%s)', async success => {
  const { api, wrapper, close } = setup('slave')
  await flushPromises()
  let finish!: () => void
  api.SetPoints.mockReturnValueOnce(new Promise((resolve, reject) => {
    finish = () => success ? resolve() : reject(new Error('database busy'))
  }))
  await wrapper.get('[name=value]').setValue('502')
  await wrapper.get('.editor').trigger('submit')
  close()
  await flushPromises()
  expect(api.ConfirmConfigurationClose).not.toHaveBeenCalled()
  finish()
  await flushPromises()
  expect(api.ConfirmConfigurationClose).toHaveBeenCalledTimes(success ? 1 : 0)
  if (!success) expect(wrapper.get('[role=alert]').text()).toContain('database busy')
})

test('closing after a simulated event leaves the runtime status out of the database', async () => {
  const { api, wrapper, close } = setup('slave')
  await flushPromises()
  await wrapper.get('#trigger').trigger('click')
  await flushPromises()
  close()
  await flushPromises()
  expect(api.ConfirmConfigurationClose).toHaveBeenCalledOnce()
  expect(api.SetPoints).not.toHaveBeenCalled()
})
