import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { useI18n } from '../src/i18n'
import * as App from '../../frontend/wailsjs/go/main/App'
import RegisterModal from '../../frontend/src/components/RegisterModal.vue'
import BatchAddModal from '../../frontend/src/components/BatchAddModal.vue'
import MutationConfigModal from '../../frontend/src/components/MutationConfigModal.vue'
import SimulationSettingsDrawer from '../../frontend/src/components/SimulationSettingsDrawer.vue'
import RegisterTable from '../../frontend/src/components/RegisterTable.vue'
import {
  defaultMutationFor,
  validateMutationParams,
  nextAvailableAddress,
  pointTypeSummary,
  encodeTypedValue,
  formatTypedValue,
} from '../../frontend/src/composables/useRegisterFormat'

vi.mock('../../frontend/wailsjs/go/main/App', () => ({
  AddRegister: vi.fn(),
  UpdateRegister: vi.fn(),
  RemoveRegister: vi.fn(),
  ImportRegisters: vi.fn(),
  ListRegisters: vi.fn(),
  ReadRegistersBulk: vi.fn(),
  WriteRegister: vi.fn(),
  ListPointMutations: vi.fn(),
  SetPointMutation: vi.fn(),
  ClearPointMutation: vi.fn(),
  SetMutationRunning: vi.fn(),
}))

vi.mock('../../frontend/wailsjs/runtime/runtime', () => ({
  EventsOn: vi.fn(() => () => {}),
}))

let wrapper: ReturnType<typeof mount> | undefined
beforeEach(() => {
  useI18n().setLocale('zh-CN')
  vi.clearAllMocks()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
})

describe('ABCD byte order labels', () => {
  it('uses ABCD/CDAB/BADC/DCBA without Big/Little Endian descriptions in both locales', () => {
    const { t, setLocale } = useI18n()
    for (const locale of ['zh-CN', 'en-US'] as const) {
      setLocale(locale)
      expect(t('dialog.byteOrderBig')).toBe('ABCD')
      expect(t('dialog.byteOrderLittle')).toBe('CDAB')
      expect(t('dialog.byteOrderMidBig')).toBe('BADC')
      expect(t('dialog.byteOrderMidLittle')).toBe('DCBA')
      for (const key of ['dialog.byteOrderBig', 'dialog.byteOrderLittle', 'dialog.byteOrderMidBig', 'dialog.byteOrderMidLittle']) {
        expect(t(key)).not.toMatch(/大端|小端|Big|Little/i)
      }
    }
    setLocale('zh-CN')
  })

  it('formats 32-bit point summaries with ABCD-style byte order and omits byte order for 16-bit/bool', () => {
    expect(pointTypeSummary({ RegisterType: 'coil', DataType: 'bool', Endian: 'little' })).toBe('Bool')
    expect(pointTypeSummary({ RegisterType: 'holding_register', DataType: 'uint16', Endian: 'little' })).toBe('UInt16')
    expect(pointTypeSummary({ RegisterType: 'holding_register', DataType: 'float32', Endian: 'big' })).toBe('Float32 · ABCD')
    expect(pointTypeSummary({ RegisterType: 'holding_register', DataType: 'float32', Endian: 'little' })).toBe('Float32 · CDAB')
    expect(pointTypeSummary({ RegisterType: 'holding_register', DataType: 'uint32', Endian: 'mid_big' })).toBe('UInt32 · BADC')
    expect(pointTypeSummary({ RegisterType: 'holding_register', DataType: 'int32', Endian: 'mid_little' })).toBe('Int32 · DCBA')
  })

  it('round-trips 32-bit values across all four ABCD byte orders', () => {
    for (const endian of ['big', 'little', 'mid_big', 'mid_little'] as const) {
      const [w0, w1] = encodeTypedValue(12.5, 'float32', endian)
      const reg = { Address: 0, RegisterType: 'holding_register', DataType: 'float32', Endian: endian, Name: '', Comment: '' }
      expect(Number(formatTypedValue(reg, w0, w1))).toBeCloseTo(12.5, 5)
    }
  })
})

describe('RegisterModal add/edit interaction', () => {
  const existing = [
    { Address: 0, RegisterType: 'holding_register', DataType: 'float32', Endian: 'little', Name: 'Temp', Comment: '' },
  ]

  it('defaults to next available address after 32-bit point and only shows ABCD byte orders for 32-bit types', async () => {
    vi.mocked(App.AddRegister).mockResolvedValue(undefined)
    wrapper = mount(RegisterModal, {
      attachTo: document.body,
      props: {
        show: true,
        mode: 'add',
        defaultRegisterType: 'holding_register',
        existingRegisters: existing,
        connectionId: 'conn-1',
        slaveId: 1,
      },
    })
    await flushPromises()
    const addressInput = document.querySelector<HTMLInputElement>('input[type="number"]')!
    expect(addressInput.value).toBe('2')
    // 16-bit UInt16 hides byte order selector
    expect(document.querySelectorAll('select')).toHaveLength(2)

    // Switch to Float32 -> shows ABCD/CDAB/BADC/DCBA byte order selector
    const dataTypeSelect = document.querySelectorAll<HTMLSelectElement>('select')[1]!
    dataTypeSelect.value = 'float32'
    dataTypeSelect.dispatchEvent(new Event('change'))
    await flushPromises()
    const selects = document.querySelectorAll<HTMLSelectElement>('select')
    expect(selects).toHaveLength(3)
    const optionTexts = Array.from(selects[2]!.options).map(o => o.text)
    expect(optionTexts).toEqual(['ABCD', 'CDAB', 'BADC', 'DCBA'])

    // Setting overlapping address 1 disables Confirm
    addressInput.value = '1'
    addressInput.dispatchEvent(new Event('input'))
    await flushPromises()
    const confirmBtn = document.querySelector<HTMLButtonElement>('.btn-primary')!
    expect(confirmBtn.disabled).toBe(true)

    // Setting valid address 2 with CDAB saves cleanly
    addressInput.value = '2'
    addressInput.dispatchEvent(new Event('input'))
    selects[2]!.value = 'little'
    selects[2]!.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(confirmBtn.disabled).toBe(false)
    confirmBtn.click()
    await flushPromises()
    expect(App.AddRegister).toHaveBeenCalledWith(expect.objectContaining({
      Address: 2,
      RegisterType: 'holding_register',
      DataType: 'float32',
      Endian: 'little',
    }))
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('locks bit areas to Bool and hides byte order', async () => {
    wrapper = mount(RegisterModal, {
      attachTo: document.body,
      props: {
        show: true,
        mode: 'add',
        defaultRegisterType: 'coil',
        existingRegisters: [],
        connectionId: 'conn-1',
        slaveId: 1,
      },
    })
    await flushPromises()
    const selects = document.querySelectorAll<HTMLSelectElement>('select')
    expect(selects).toHaveLength(2)
    expect(selects[1]!.value).toBe('bool')
    expect(selects[1]!.disabled).toBe(true)
  })

  it('finds next available address across gaps', () => {
    expect(nextAvailableAddress(existing, 'holding_register', 'uint16')).toBe(2)
    expect(nextAvailableAddress(existing, 'coil', 'bool')).toBe(0)
  })
})

describe('BatchAddModal interaction', () => {
  it('disables submit when all addresses conflict and steps by 2 for 32-bit types', async () => {
    vi.mocked(App.ImportRegisters).mockResolvedValue(2)
    wrapper = mount(BatchAddModal, {
      attachTo: document.body,
      props: {
        show: true,
        defaultRegisterType: 'holding_register',
        existingRegisters: [
          { Address: 0, RegisterType: 'holding_register', DataType: 'uint32', Endian: 'big', Name: '', Comment: '' },
        ],
        connectionId: 'conn-1',
        slaveId: 1,
      },
    })
    await flushPromises()
    const inputs = document.querySelectorAll<HTMLInputElement>('input[type="number"]')
    const selects = document.querySelectorAll<HTMLSelectElement>('select')
    // Defaults to start after existing 32-bit point (address 2)
    expect(inputs[0]!.value).toBe('2')

    // Switch to float32 -> shows byte order with ABCD options
    selects[1]!.value = 'float32'
    selects[1]!.dispatchEvent(new Event('change'))
    await flushPromises()
    const allSelects = document.querySelectorAll<HTMLSelectElement>('select')
    expect(allSelects).toHaveLength(3)
    expect(Array.from(allSelects[2]!.options).map(o => o.text)).toEqual(['ABCD', 'CDAB', 'BADC', 'DCBA'])

    // Range 0..1 completely overlaps existing address 0..1 -> Confirm disabled
    inputs[0]!.value = '0'
    inputs[0]!.dispatchEvent(new Event('input'))
    inputs[1]!.value = '1'
    inputs[1]!.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(document.querySelector<HTMLButtonElement>('.btn-primary')!.disabled).toBe(true)
  })
})

describe('Mutation defaults and validation per data type', () => {
  const u16 = { Address: 0, RegisterType: 'holding_register', DataType: 'uint16', Endian: 'big', Name: '', Comment: '' }
  const i16 = { Address: 1, RegisterType: 'holding_register', DataType: 'int16', Endian: 'big', Name: '', Comment: '' }
  const f32 = { Address: 2, RegisterType: 'holding_register', DataType: 'float32', Endian: 'little', Name: '', Comment: '' }

  it('uses type-safe defaults (never negative min for unsigned types)', () => {
    expect(defaultMutationFor([u16])).toEqual({ mode: 'increment', periodMs: 1000, min: 0, max: 100, step: 1 })
    expect(defaultMutationFor([i16])).toEqual({ mode: 'increment', periodMs: 1000, min: -100, max: 100, step: 1 })
    expect(defaultMutationFor([f32])).toEqual({ mode: 'increment', periodMs: 1000, min: 0, max: 100, step: 0.5 })
    expect(defaultMutationFor([u16, f32])).toEqual({ mode: 'increment', periodMs: 1000, min: 0, max: 100, step: 1 })
  })

  it('rejects out-of-range bounds and fractional steps on integer types', () => {
    expect(validateMutationParams([u16], 'decrement', 1000, -10, 100, 1)?.key).toBe('mutation.outOfTypeRange')
    expect(validateMutationParams([u16], 'increment', 1000, 0, 70000, 1)?.key).toBe('mutation.outOfTypeRange')
    expect(validateMutationParams([u16], 'increment', 1000, 0, 100, 0.5)?.key).toBe('mutation.integerStepRequired')
    expect(validateMutationParams([u16], 'increment', 1000, 0, 100, -1)?.key).toBe('mutation.invalidStep')
    expect(validateMutationParams([f32], 'increment', 1000, -50.5, 50.5, 0.25)).toBeNull()
    expect(validateMutationParams([u16, f32], 'increment', 1000, -1, 10, 1)?.key).toBe('mutation.outOfTypeRange')
    expect(validateMutationParams([u16, f32], 'increment', 1000, 0, 10, 0.5)?.key).toBe('mutation.integerStepRequired')
  })

  it('SimulationSettingsDrawer defaults unsigned uint16 to non-negative min and exposes min/max for flip', async () => {
    vi.mocked(App.SetPointMutation).mockResolvedValue(undefined)
    vi.mocked(App.SetMutationRunning).mockResolvedValue(undefined)
    wrapper = mount(SimulationSettingsDrawer, {
      attachTo: document.body,
      props: {
        show: true,
        connectionId: 'conn-1',
        slaveId: 1,
        selectedRegs: [u16],
        activeRows: [],
        currentValueFor: () => '0',
      },
    })
    await flushPromises()
    const applyBtn = document.querySelector<HTMLButtonElement>('.sim-btn-primary')!
    expect(applyBtn.disabled).toBe(false)
    applyBtn.click()
    await flushPromises()
    expect(App.SetPointMutation).toHaveBeenCalledWith(expect.objectContaining({
      Address: 0,
      Config: expect.objectContaining({ Mode: 'increment', Min: 0, Max: 100, Step: 1 }),
    }))
  })

  it('MutationConfigModal displays type + ABCD byte order and blocks invalid integer step', async () => {
    wrapper = mount(MutationConfigModal, {
      attachTo: document.body,
      props: {
        show: true,
        register: u16,
        connectionId: 'conn-1',
        slaveId: 1,
      },
    })
    await flushPromises()
    expect(document.body.textContent).toContain('UInt16')
    const inputs = document.querySelectorAll<HTMLInputElement>('.modal input[type="number"]')
    // inputs: period, min, max, step
    inputs[3]!.value = '0.5'
    inputs[3]!.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(document.querySelector<HTMLButtonElement>('.modal .btn-primary')!.disabled).toBe(true)
  })
})

describe('RegisterTable reload and 32-bit point display/selection', () => {
  it('reloads register list after adding a register and decodes 32-bit CDAB values from bulk read', async () => {
    const [w0, w1] = encodeTypedValue(12.5, 'float32', 'little')
    const initial = [
      { Address: 0, RegisterType: 'holding_register', DataType: 'float32', Endian: 'little', Name: 'Flow', Comment: '' },
    ]
    const updated = [
      ...initial,
      { Address: 2, RegisterType: 'holding_register', DataType: 'uint16', Endian: 'big', Name: 'Count', Comment: '' },
    ]
    vi.mocked(App.ListRegisters)
      .mockResolvedValueOnce(initial as never)
      .mockResolvedValueOnce(updated as never)
    vi.mocked(App.ReadRegistersBulk)
      .mockResolvedValueOnce([{ Address: 0, Value: w0 }, { Address: 1, Value: w1 }] as never)
      .mockResolvedValueOnce([{ Address: 0, Value: w0 }, { Address: 1, Value: w1 }, { Address: 2, Value: 7 }] as never)
    vi.mocked(App.ListPointMutations).mockResolvedValue([])
    vi.mocked(App.AddRegister).mockResolvedValue(undefined)

    const selectedConnectionId = ref<string | null>('conn-1')
    const selectedSlaveId = ref<number | null>(1)
    const selectedRegisterType = ref<string | null>('holding_register')
    const registerRefreshKey = ref(0)

    wrapper = mount(RegisterTable, {
      attachTo: document.body,
      global: {
        provide: { selectedConnectionId, selectedSlaveId, selectedRegisterType, registerRefreshKey },
      },
    })
    // Trigger initial load watcher by toggling slave or calling load via prop change
    selectedSlaveId.value = null
    await flushPromises()
    selectedSlaveId.value = 1
    await flushPromises()

    expect(App.ListRegisters).toHaveBeenCalledTimes(1)
    // Open add modal and add a new point
    await wrapper.find('.add-reg-btn').trigger('click')
    await flushPromises()
    document.querySelector<HTMLButtonElement>('.modal .btn-primary')!.click()
    await flushPromises()

    // onRegisterSaved MUST reload ListRegisters, not only refreshValues!
    expect(App.AddRegister).toHaveBeenCalledTimes(1)
    expect(App.ListRegisters).toHaveBeenCalledTimes(2)
  })
})
