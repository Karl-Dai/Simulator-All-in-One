import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { canUseWebGL2, glassMode, initGlassCapability, resolveGlassMode } from '../../ui/glass/capability'
import SlButton from '../../ui/components/SlButton.vue'
import SlInput from '../../ui/components/SlInput.vue'
import SlSelect from '../../ui/components/SlSelect.vue'
import SlCheckbox from '../../ui/components/SlCheckbox.vue'
import SlSwitch from '../../ui/components/SlSwitch.vue'
import SlSegmented from '../../ui/components/SlSegmented.vue'
import SlDialog from '../../ui/components/SlDialog.vue'
import SlMenu from '../../ui/components/SlMenu.vue'
import SlToast from '../../ui/components/SlToast.vue'
import SlToolbar from '../../ui/components/SlToolbar.vue'
import SlPanel from '../../ui/components/SlPanel.vue'

const mounted: ReturnType<typeof mount>[] = []
const disposers: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach(w => w.unmount())
  disposers.splice(0).forEach(d => d())
  delete document.documentElement.dataset.simlabGlass
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('runtime glass capability detection', () => {
  it('resolves webgl, css fallback, and off modes properly', () => {
    expect(resolveGlassMode(true, false)).toBe('webgl')
    expect(resolveGlassMode(false, false)).toBe('css')
    expect(resolveGlassMode(true, true)).toBe('off')
    expect(resolveGlassMode(true, false, 'css')).toBe('css')
    expect(resolveGlassMode(true, false, 'off')).toBe('off')
    expect(resolveGlassMode(false, false, 'webgl')).toBe('css')
  })

  it('probes WebGL2 cleanly and releases temporary context', () => {
    const loseContext = vi.fn()
    const getContext = vi.fn().mockReturnValue({ getExtension: () => ({ loseContext }) })
    expect(canUseWebGL2({ createElement: () => ({ getContext }) as unknown as HTMLElement })).toBe(true)
    expect(loseContext).toHaveBeenCalledOnce()

    expect(canUseWebGL2({ createElement: () => ({ getContext: () => null }) as unknown as HTMLElement })).toBe(false)
    expect(canUseWebGL2({ createElement: () => { throw new Error('denied') } })).toBe(false)
  })

  it('syncs html[data-simlab-glass] and responds to reduced-transparency changes', () => {
    let reduced = false
    let onChange: (() => void) | undefined
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      get matches() { return reduced },
      addEventListener: (_: string, handler: () => void) => { onChange = handler },
      removeEventListener: vi.fn(),
    }))
    disposers.push(initGlassCapability())
    disposers.push(initGlassCapability())
    expect(document.documentElement.dataset.simlabGlass).toBe('css')
    expect(glassMode.value).toBe('css')

    reduced = true
    onChange?.()
    expect(document.documentElement.dataset.simlabGlass).toBe('off')
    expect(glassMode.value).toBe('off')

    reduced = false
    onChange?.()
    disposers.push(initGlassCapability({ forceMode: 'css' }))
    expect(document.documentElement.dataset.simlabGlass).toBe('css')
    disposers.push(initGlassCapability({ forceMode: 'off' }))
    expect(document.documentElement.dataset.simlabGlass).toBe('off')
  })
})

describe('Sl* shared components', () => {
  it('renders SlButton variants, icon slot and loading state', () => {
    const w = mount(SlButton, {
      props: { variant: 'secondary', size: 'sm', pill: true },
      slots: { icon: '<span class="ic">*</span>', default: 'Cancel' },
    })
    mounted.push(w)
    expect(w.classes()).toContain('sl-btn--secondary')
    expect(w.classes()).toContain('sl-btn--sm')
    expect(w.classes()).toContain('sl-btn--pill')
    expect(w.classes()).toContain('sl-glass')
    expect(w.find('.ic').exists()).toBe(true)
    expect(w.text()).toContain('Cancel')
  })

  it('keeps SlInput as a single <input> root and exposes focus/select', async () => {
    const w = mount(SlInput, {
      attachTo: document.body,
      props: { modelValue: 'abc', monospace: true, error: true },
      attrs: { class: 'dialog-input' },
    })
    mounted.push(w)
    expect(w.element.tagName).toBe('INPUT')
    expect(w.classes()).toContain('dialog-input')
    expect(w.classes()).toContain('is-mono')
    expect(w.classes()).toContain('is-invalid')
    ;(w.vm as unknown as { focus(): void; select(): void }).focus()
    expect(document.activeElement).toBe(w.element)
    ;(w.vm as unknown as { select(): void }).select()
    await w.setValue('xyz')
    expect(w.emitted('update:modelValue')?.[0]).toEqual(['xyz'])
  })

  it('supports both options prop and slot in SlSelect and forwards native attrs to <select>', async () => {
    const w = mount(SlSelect, {
      props: {
        modelValue: 1,
        options: [
          { value: 1, label: 'One' },
          { value: 'b', label: 'Beta' },
        ],
      },
      attrs: {
        id: 'proto-role',
        name: 'role',
        'aria-label': 'Protocol role',
        'data-testid': 'role-select',
        class: 'custom-wrap',
      },
      slots: { default: '<option value="c">Gamma</option>' },
    })
    mounted.push(w)
    expect(w.findAll('option')).toHaveLength(3)
    expect(w.classes()).toContain('custom-wrap')
    expect(w.attributes('id')).toBeUndefined()
    expect(w.attributes('data-testid')).toBeUndefined()

    const select = w.get('select')
    expect(select.attributes('id')).toBe('proto-role')
    expect(select.attributes('name')).toBe('role')
    expect(select.attributes('aria-label')).toBe('Protocol role')
    expect(select.attributes('data-testid')).toBe('role-select')

    await select.setValue('1')
    expect(w.emitted('update:modelValue')?.[0]).toEqual([1])
    await select.setValue('c')
    expect(w.emitted('update:modelValue')?.[1]).toEqual(['c'])
  })

  it('handles SlCheckbox indeterminate and SlSwitch switch role', async () => {
    const cb = mount(SlCheckbox, { props: { modelValue: false, indeterminate: true, label: 'All' } })
    mounted.push(cb)
    expect((cb.get('input').element as HTMLInputElement).indeterminate).toBe(true)
    await cb.get('input').setValue(true)
    expect(cb.emitted('update:modelValue')?.[0]).toEqual([true])

    const sw = mount(SlSwitch, { props: { modelValue: true, label: 'Auto' } })
    mounted.push(sw)
    expect(sw.get('[role="switch"]').attributes('aria-checked')).toBe('true')
  })

  it('supports keyboard navigation and highlight marker in SlSegmented', async () => {
    const w = mount(SlSegmented, {
      attachTo: document.body,
      props: {
        modelValue: 'all',
        ariaLabel: 'Views',
        options: [
          { value: 'all', label: 'All', count: 12 },
          { value: 'fav', label: 'Favorites', count: 2 },
        ],
      },
    })
    mounted.push(w)
    expect(w.find('[data-glass-highlight]').exists()).toBe(true)
    const radios = w.findAll('[role="radio"]')
    await radios[0].trigger('keydown', { key: 'ArrowRight' })
    expect(w.emitted('update:modelValue')?.[0]).toEqual(['fav'])
  })

  it('enforces busy/Escape/focus semantics in SlDialog and supports actions slot', async () => {
    const w = mount(SlDialog, {
      attachTo: document.body,
      props: { open: true, title: 'Write', busy: true, closeLabel: 'Close', teleport: false },
      slots: { default: '<p>Body</p>', actions: '<button type="button" class="save">Save</button>' },
    })
    mounted.push(w)
    expect(w.get('[role="dialog"]').attributes('aria-modal')).toBe('true')
    expect(w.get('.sl-dialog__close').attributes('disabled')).toBeDefined()
    await w.get('.sl-dialog-backdrop').trigger('mousedown')
    expect(w.emitted('close')).toBeUndefined()
    await w.setProps({ busy: false })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('renders SlMenu, SlToast, SlToolbar and SlPanel cleanly', async () => {
    const menu = mount(SlMenu, { slots: { default: '<button class="sl-menu-item">Item</button>' } })
    const toast = mount(SlToast, { props: { open: true, message: 'Saved', tone: 'success', actionLabel: 'Undo' } })
    const bar = mount(SlToolbar, { slots: { default: '<span>Bar</span>' } })
    const panel = mount(SlPanel, { props: { flat: true }, slots: { default: '<span>Table</span>' } })
    mounted.push(menu, toast, bar, panel)

    expect(menu.classes()).toContain('sl-glass-strong')
    expect(bar.classes()).toContain('sl-glass')
    expect(panel.classes()).toContain('sl-flat')
    await toast.get('button').trigger('click')
    expect(toast.emitted('action')).toHaveLength(1)
  })
})
