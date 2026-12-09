import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { dialogKey } from '@shared/composables/useDialog'
import { useI18n } from '@shared/i18n'
import PeriodicInterrogationModal from '../src/components/PeriodicInterrogationModal.vue'
import NewConnectionModal from '../src/components/NewConnectionModal.vue'
import Toolbar from '../src/components/Toolbar.vue'
import ConnectionTree from '../src/components/ConnectionTree.vue'
import type { ConnectionInfo } from '../src/types'

const invokeMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: () => Promise.resolve(null),
  save: () => Promise.resolve(null),
}))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: () => Promise.resolve() }))

function makeConn(overrides: Partial<ConnectionInfo> = {}): ConnectionInfo {
  return {
    id: 'conn_1',
    target_address: '127.0.0.1',
    port: 2404,
    common_addresses: [1, 7],
    state: 'Connected',
    use_socks5: false,
    socks5_proxy_address: '127.0.0.1',
    socks5_proxy_port: 1080,
    socks5_username: '',
    socks5_password: '',
    socks5_remote_dns: true,
    use_tls: false,
    ca_file: '',
    cert_file: '',
    key_file: '',
    accept_invalid_certs: false,
    tls_version: 'auto',
    t0: 30,
    channel_retry_s: 5,
    t1: 15,
    t2: 10,
    t3: 20,
    k: 12,
    w: 8,
    default_qoi: 20,
    default_qcc: 5,
    interrogate_period_s: 0,
    counter_interrogate_period_s: 0,
    broadcast_address: 0xFFFF,
    ...overrides,
  }
}

describe('IEC 104 Master periodic general interrogation', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    localStorage.clear()
    useI18n().setLocale('zh-CN')
  })

  it('configures periodic GI live without disconnecting and supports save-and-send across all CAs', async () => {
    const conn = makeConn({ interrogate_period_s: 0, common_addresses: [1, 7], state: 'Connected' })
    const updatedConn = makeConn({ interrogate_period_s: 30, common_addresses: [1, 7], state: 'Connected' })
    const refreshTree = vi.fn()
    const refreshData = vi.fn()
    const showAlert = vi.fn(() => Promise.resolve())

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_connections') return Promise.resolve([conn])
      if (cmd === 'update_periodic_interrogation') return Promise.resolve(updatedConn)
      if (cmd === 'send_interrogation') return Promise.resolve()
      return Promise.reject(new Error(`unexpected command ${cmd}`))
    })

    const wrapper = mount(PeriodicInterrogationModal, {
      props: { visible: true },
      global: {
        stubs: { Teleport: true, Transition: false },
        provide: {
          [dialogKey as symbol]: { showAlert, showConfirm: vi.fn(() => Promise.resolve(false)) },
          refreshTree,
          refreshData,
        },
      },
    })

    await (wrapper.vm as unknown as { openForConnection(id: string): Promise<void> }).openForConnection('conn_1')
    await nextTick()

    await wrapper.find('[data-testid="gi-preset-30"]').trigger('click')
    await nextTick()
    expect((wrapper.find('[data-testid="periodic-gi-period"]').element as HTMLInputElement).value).toBe('30')

    await wrapper.find('[data-testid="periodic-save-and-send"]').trigger('click')
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith('update_periodic_interrogation', {
      id: 'conn_1',
      interrogatePeriodS: 30,
      counterInterrogatePeriodS: 0,
    })
    expect(invokeMock).toHaveBeenCalledWith('send_interrogation', { id: 'conn_1', commonAddress: 1 })
    expect(invokeMock).toHaveBeenCalledWith('send_interrogation', { id: 'conn_1', commonAddress: 7 })
    expect(invokeMock).not.toHaveBeenCalledWith('disconnect_master', expect.anything())
    expect(refreshData).toHaveBeenCalledOnce()
    expect(refreshTree).toHaveBeenCalledOnce()
    expect(wrapper.emitted('updated')?.[0]).toEqual([updatedConn])
    wrapper.unmount()
  })

  it('rejects invalid enabled period without calling backend and allows turning periodic GI off', async () => {
    const conn = makeConn({ interrogate_period_s: 15, state: 'Disconnected' })
    const refreshTree = vi.fn()
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_connections') return Promise.resolve([conn])
      if (cmd === 'update_periodic_interrogation') return Promise.resolve(makeConn({ interrogate_period_s: 0 }))
      return Promise.resolve()
    })

    const wrapper = mount(PeriodicInterrogationModal, {
      props: { visible: true },
      global: {
        stubs: { Teleport: true, Transition: false },
        provide: {
          [dialogKey as symbol]: { showAlert: vi.fn(() => Promise.resolve()), showConfirm: vi.fn(() => Promise.resolve(false)) },
          refreshTree,
          refreshData: vi.fn(),
        },
      },
    })

    await (wrapper.vm as unknown as { openForConnection(id: string): Promise<void> }).openForConnection('conn_1')
    await nextTick()

    await wrapper.find('[data-testid="periodic-gi-period"]').setValue('0')
    await wrapper.find('[data-testid="periodic-save"]').trigger('click')
    await flushPromises()
    expect(invokeMock).not.toHaveBeenCalledWith('update_periodic_interrogation', expect.anything())
    expect(wrapper.find('.form-error').exists()).toBe(true)

    await wrapper.find('[data-testid="gi-preset-0"]').trigger('click')
    await wrapper.find('[data-testid="periodic-save"]').trigger('click')
    await flushPromises()
    expect(invokeMock).toHaveBeenCalledWith('update_periodic_interrogation', {
      id: 'conn_1',
      interrogatePeriodS: 0,
      counterInterrogatePeriodS: 0,
    })
    wrapper.unmount()
  })

  it('surfaces periodic GI outside collapsed protocol params and sanitizes empty input in NewConnectionModal', async () => {
    invokeMock.mockResolvedValue(makeConn({ interrogate_period_s: 0 }))
    const wrapper = mount(NewConnectionModal, {
      props: { visible: true },
      global: {
        stubs: { Teleport: true, Transition: false },
        provide: {
          [dialogKey as symbol]: { showAlert: vi.fn(() => Promise.resolve()), showConfirm: vi.fn(() => Promise.resolve(false)) },
          selectedConnectionId: ref<string | null>(null),
          selectedConnectionState: ref('Disconnected'),
          selectedCA: ref<number | null>(null),
          selectedCategory: ref<string | null>(null),
          refreshTree: vi.fn(),
        },
      },
    })

    const autoPoll = wrapper.find('.auto-poll-section')
    expect(autoPoll.exists()).toBe(true)
    const inputs = autoPoll.findAll('input[type="number"]')
    expect(inputs).toHaveLength(2)

    // Clearing the numeric input yields '' in Vue v-model.number; submission must sanitize to 0.
    await inputs[0].setValue('')
    await wrapper.find('.btn-primary').trigger('click')
    await flushPromises()

    expect(invokeMock).toHaveBeenCalledWith(
      'create_connection',
      expect.objectContaining({
        request: expect.objectContaining({
          interrogate_period_s: 0,
          counter_interrogate_period_s: 0,
        }),
      }),
    )
    wrapper.unmount()
  })

  it('shows active periodic GI status button in Toolbar and clickable GI badge in ConnectionTree', async () => {
    const conn = makeConn({ id: 'conn_gi', interrogate_period_s: 45, state: 'Connected' })
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === 'list_connections') return Promise.resolve([conn])
      return Promise.resolve()
    })

    const toolbar = mount(Toolbar, {
      attachTo: document.body,
      global: {
        provide: {
          selectedConnectionId: ref<string | null>('conn_gi'),
          selectedConnectionState: ref('Connected'),
          refreshTree: vi.fn(),
          refreshData: vi.fn(),
          resetWorkspaceView: vi.fn(),
          openParseFrame: () => {},
          checkUpdate: () => Promise.resolve(null),
          [dialogKey as symbol]: { showAlert: vi.fn(() => Promise.resolve()), showConfirm: vi.fn(() => Promise.resolve(false)) },
        },
        stubs: {
          AboutDialog: true,
          ControlDialog: true,
          LangSwitch: true,
          VersionBadge: true,
          NewConnectionModal: true,
        },
      },
    })
    await flushPromises()

    const periodicBtn = toolbar.find('[data-testid="periodic-gi-btn"]')
    expect(periodicBtn.exists()).toBe(true)
    expect(periodicBtn.text()).toContain('45s')
    expect(periodicBtn.classes()).toContain('active')
    toolbar.unmount()

    const openPeriodic = vi.fn()
    const tree = mount(ConnectionTree, {
      global: {
        provide: {
          treeRefreshKey: ref(0),
          refreshTree: vi.fn(),
          openEditConnection: vi.fn(),
          openPeriodicInterrogation: openPeriodic,
          changedCategories: ref(new Map()),
          categoryCounts: ref(new Map()),
          [dialogKey as symbol]: { showAlert: vi.fn(() => Promise.resolve()), showConfirm: vi.fn(() => Promise.resolve(false)) },
        },
      },
    })
    await flushPromises()

    const giBadge = tree.find('.feature-badge.gi')
    expect(giBadge.exists()).toBe(true)
    expect(giBadge.text()).toBe('GI 45s')
    await giBadge.trigger('click')
    expect(openPeriodic).toHaveBeenCalledWith('conn_gi')
    tree.unmount()
  })
})
