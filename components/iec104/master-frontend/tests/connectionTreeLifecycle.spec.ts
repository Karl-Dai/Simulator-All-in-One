// issue #64: a tree from the replaced workspace can still have a pending
// list_connections request. Its late response must not overwrite the new tree
// or prune the new App instance's injected category/flash maps.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import ConnectionTree from '../src/components/ConnectionTree.vue'
import type { ChangedCategoriesMap, CategoryCountsMap, ConnectionInfo } from '../src/types'

const invokeMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function connection(id: string, overrides: Partial<ConnectionInfo> = {}): ConnectionInfo {
  return {
    id,
    target_address: '192.0.2.1',
    port: 2404,
    state: 'Disconnected',
    common_addresses: [1],
    use_tls: false,
    use_socks5: false,
    ...overrides,
  } as ConnectionInfo
}

function mountTree(
  categoryCounts = ref<CategoryCountsMap>(new Map()),
  changedCategories = ref<ChangedCategoriesMap>(new Map()),
  openEditConnection = vi.fn(),
) {
  const treeRefreshKey = ref(0)
  const wrapper = mount(ConnectionTree, {
    global: {
      provide: {
        treeRefreshKey,
        refreshTree: vi.fn(),
        openEditConnection,
        categoryCounts,
        changedCategories,
      },
    },
  })
  return { wrapper, treeRefreshKey, categoryCounts, changedCategories, openEditConnection }
}

describe('ConnectionTree workspace lifecycle', () => {
  let wrapper: VueWrapper | null = null

  beforeEach(() => {
    invokeMock.mockReset()
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('does not commit or prune injected maps after unmount', async () => {
    const pending = deferred<ConnectionInfo[]>()
    invokeMock.mockReturnValue(pending.promise)
    const categoryCounts = ref<CategoryCountsMap>(new Map([
      ['new-workspace', new Map()],
    ]))
    const changedCategories = ref<ChangedCategoriesMap>(new Map([
      ['new-workspace', new Map([[1, new Set(['single_point'])]])],
    ]))
    const mounted = mountTree(categoryCounts, changedCategories)
    wrapper = mounted.wrapper
    await nextTick()
    const vm = wrapper.vm as unknown as { connections: unknown[] }

    wrapper.unmount()
    wrapper = null
    pending.resolve([connection('old-workspace')])
    await flushPromises()

    expect(vm.connections).toEqual([])
    expect(categoryCounts.value.has('new-workspace')).toBe(true)
    expect(changedCategories.value.has('new-workspace')).toBe(true)
  })

  it('lets only the newest overlapping list request update the tree', async () => {
    const stale = deferred<ConnectionInfo[]>()
    let requestCount = 0
    invokeMock.mockImplementation(() => {
      requestCount++
      return requestCount === 1
        ? stale.promise
        : Promise.resolve([connection('fresh')])
    })
    const mounted = mountTree()
    wrapper = mounted.wrapper
    await nextTick()

    mounted.treeRefreshKey.value++
    await nextTick()
    await flushPromises()
    expect(wrapper.find('.node-label').text()).toContain('192.0.2.1')

    stale.resolve([connection('stale')])
    await flushPromises()

    const vm = wrapper.vm as unknown as { connections: Array<{ info: ConnectionInfo }> }
    expect(vm.connections.map(item => item.info.id)).toEqual(['fresh'])
  })

  it('lists every normalized-measured Type ID, including M_ME_ND_1 (21)', async () => {
    invokeMock.mockResolvedValue([connection('conn-1')])
    const mounted = mountTree()
    wrapper = mounted.wrapper
    await flushPromises()

    const normalized = wrapper.findAll('.tree-child')
      .find(node => node.text().includes('Normalized') || node.text().includes('归一化'))
    expect(normalized).toBeDefined()
    expect(normalized!.text()).toContain('9 · 10 · 21 · 34')
  })

  it('shows clickable TLS and SOCKS5 badges on secured connections', async () => {
    const secure = connection('secure', { use_tls: true, use_socks5: true })
    invokeMock.mockResolvedValue([secure])
    const openEditConnection = vi.fn()
    const mounted = mountTree(ref(new Map()), ref(new Map()), openEditConnection)
    wrapper = mounted.wrapper
    await flushPromises()
    await nextTick()

    const badges = wrapper.findAll('.feature-badge')
    expect(badges.map(badge => badge.text())).toEqual(['TLS', 'S5'])
    await badges[0].trigger('click')
    await badges[1].trigger('click')
    expect(openEditConnection).toHaveBeenNthCalledWith(1, 'secure')
    expect(openEditConnection).toHaveBeenNthCalledWith(2, 'secure')
  })
})


describe('ConnectionTree point presence', () => {
  it.each([{ addresses: [1] }, { addresses: [1, 2] }])('updates populated and empty categories with CAs $addresses', async ({ addresses }) => {
    invokeMock.mockResolvedValue([connection('counts', { common_addresses: addresses })])
    const counts = ref<CategoryCountsMap>(new Map([
      ['counts', new Map(addresses.map(ca => [ca, new Map([['float_measured', ca === 1 ? 48 : 28]])]))],
    ]))
    const { wrapper } = mountTree(counts)
    try {
      await flushPromises()
      const rows = wrapper.findAll('.tree-child')
      const populated = rows[6]
      const empty = rows[0]
      expect(populated.classes()).toContain('has-points')
      expect(populated.find('.node-count').text()).toBe('48')
      expect(empty.classes()).not.toContain('has-points')
      expect(empty.find('.node-count').text()).toBe('0')
      expect(populated.find('.node-count').attributes('title')).toContain('48')

      await populated.trigger('click')
      expect(populated.classes()).toContain('selected')
      expect(populated.classes()).toContain('has-points')
      // 第 4 项回归：分类事件必须带上连接当前状态，父组件才能同步状态栏。
      expect(wrapper.emitted('category-select')?.[0]).toEqual(['counts', 'float_measured', addresses.length > 1 ? 1 : null, 'Disconnected'])
      if (addresses.length > 1) expect(rows[14].find('.node-count').text()).toBe('28')

      counts.value = new Map([['counts', new Map([[1, new Map([['single_point', 3]])]])]])
      await nextTick()
      expect(populated.classes()).not.toContain('has-points')
      expect(populated.classes()).toContain('selected')
      expect(populated.find('.node-count').text()).toBe('0')
      expect(empty.classes()).toContain('has-points')
      expect(empty.find('.node-count').text()).toBe('3')
    } finally {
      wrapper.unmount()
    }
  })
})
