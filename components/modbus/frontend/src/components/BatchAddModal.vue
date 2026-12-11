<script setup lang="ts">
import { vModal } from 'shared-frontend'
import { ref, computed, watch } from 'vue'
import * as App from '../../wailsjs/go/main/App'
import { useI18n, showAlert } from 'shared-frontend'
import {
  ENDIAN_OPTIONS, isBitArea, is32BitType, pointWidth, nextAvailableAddress,
} from '../composables/useRegisterFormat'

const { t } = useI18n()

interface Register {
  Address: number
  RegisterType: string
  DataType: string
  Endian: string
  Name: string
  Comment: string
}

interface Props {
  show: boolean
  existingRegisters: Register[]
  connectionId: string
  slaveId: number
  defaultRegisterType?: string | null
}

const props = defineProps<Props>()
const emit = defineEmits<{
  close: []
  saved: []
}>()

const startAddress = ref<number>(0)
const endAddress = ref<number>(19)
const formType = ref('holding_register')
const formDataType = ref('uint16')
const formEndian = ref('big')
const namePrefix = ref('')
const isSaving = ref(false)
const userEditedRange = ref(false)

const isBit = computed(() => isBitArea(formType.value))
const needsByteOrder = computed(() => !isBit.value && is32BitType(formDataType.value))
const wordWidth = computed(() => pointWidth(formType.value, formDataType.value))

function applyDefaultRange(area: string, dt: string) {
  const w = pointWidth(area, dt)
  const next = nextAvailableAddress(props.existingRegisters, area, dt) ?? 0
  startAddress.value = next
  // Default to 10 points (10 addresses for 1-word/bit, 20 addresses for 32-bit).
  endAddress.value = Math.min(65535, next + 10 * w - 1)
}

watch(
  () => [props.show, props.defaultRegisterType] as const,
  ([visible]) => {
    if (!visible) return
    userEditedRange.value = false
    const area = props.defaultRegisterType || 'holding_register'
    const dt = isBitArea(area) ? 'bool' : 'uint16'
    formType.value = area
    formDataType.value = dt
    formEndian.value = 'big'
    namePrefix.value = ''
    applyDefaultRange(area, dt)
  },
  { immediate: true }
)

watch(formType, (area) => {
  if (isBitArea(area)) {
    formDataType.value = 'bool'
  } else if (formDataType.value === 'bool') {
    formDataType.value = 'uint16'
  }
  if (!userEditedRange.value) applyDefaultRange(area, formDataType.value)
})

watch(formDataType, (dt) => {
  if (!userEditedRange.value) {
    applyDefaultRange(formType.value, dt)
  } else if (pointWidth(formType.value, dt) === 2
    && Number.isInteger(startAddress.value) && Number.isInteger(endAddress.value)
    && endAddress.value >= startAddress.value
    && (endAddress.value - startAddress.value + 1) % 2 !== 0
    && endAddress.value < 65535) {
    endAddress.value += 1
  }
})

const candidateAddresses = computed(() => {
  const s = startAddress.value
  const e = endAddress.value
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e > 65535 || s > e) return []
  const result: number[] = []
  for (let address = s; address <= e; address += wordWidth.value) {
    if (address + wordWidth.value - 1 > e || address + wordWidth.value - 1 > 65535) break
    result.push(address)
  }
  return result
})

const hasTrailingOddAddress = computed(() => {
  const s = startAddress.value
  const e = endAddress.value
  return wordWidth.value === 2 && Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e >= s && (e - s + 1) % 2 !== 0
})

const count = computed(() => candidateAddresses.value.length)

function overlapsExisting(address: number): boolean {
  const candidateEnd = address + wordWidth.value - 1
  return props.existingRegisters.some((register) => {
    if (register.RegisterType !== formType.value) return false
    const existingEnd = register.Address + pointWidth(register.RegisterType, register.DataType) - 1
    return address <= existingEnd && register.Address <= candidateEnd
  })
}

const existingCount = computed(() => {
  return candidateAddresses.value.filter(overlapsExisting).length
})

const newCount = computed(() => count.value - existingCount.value)
const newAddressCount = computed(() => newCount.value * wordWidth.value)

const isValid = computed(() => {
  return newCount.value > 0 && count.value <= 50000
})

async function handleConfirm() {
  if (!isValid.value || isSaving.value) return
  isSaving.value = true

  const effectiveDataType = isBit.value ? 'bool' : formDataType.value
  const effectiveEndian = needsByteOrder.value ? formEndian.value : 'big'
  const registers = []
  for (const addr of candidateAddresses.value) {
    if (overlapsExisting(addr)) continue
    registers.push({
      Address: addr,
      RegisterType: formType.value,
      DataType: effectiveDataType,
      Endian: effectiveEndian,
      Name: namePrefix.value ? `${namePrefix.value}_${addr}` : '',
      Comment: '',
    })
  }

  try {
    await App.ImportRegisters({
      Mode: 'append',
      ConnectionID: props.connectionId,
      SlaveID: props.slaveId,
      Points: registers,
    })
    emit('saved')
    emit('close')
  } catch (err) {
    await showAlert(t('errors.batchAddFailed', { err: String(err) }))
  } finally {
    isSaving.value = false
  }
}

function handleBackdropClick(e: MouseEvent) {
  if ((e.target as HTMLElement).classList.contains('modal-backdrop') && !isSaving.value) {
    emit('close')
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" v-modal="() => { if (!isSaving) emit('close') }" class="modal-backdrop sl-scrim" @click="handleBackdropClick">
      <div class="modal sl-glass-strong">
        <div class="modal-header">
          <span class="modal-title">{{ t('batchAdd.title') }}</span>
          <button class="btn-close" :disabled="isSaving" @click="$emit('close')">×</button>
        </div>

        <div class="modal-body">
          <div class="form-row">
            <div class="form-group half">
              <label class="form-label">{{ t('table.startAddress') }}</label>
              <input v-model.number="startAddress" type="number" class="form-input" min="0" max="65535" step="1" :disabled="isSaving" @input="userEditedRange = true" />
            </div>
            <div class="form-group half">
              <label class="form-label">{{ t('table.endAddress') }}</label>
              <input v-model.number="endAddress" type="number" class="form-input" min="0" max="65535" step="1" :disabled="isSaving" @input="userEditedRange = true" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('table.type') }}</label>
            <select v-model="formType" class="form-select" :disabled="isSaving">
              <option value="coil">{{ t('table.coil') }} (Coil)</option>
              <option value="discrete_input">{{ t('table.discreteInput') }} (Discrete Input)</option>
              <option value="input_register">{{ t('table.inputRegister') }} (Input Register)</option>
              <option value="holding_register">{{ t('table.holdingRegister') }} (Holding Register)</option>
            </select>
          </div>

          <div class="form-row">
            <div class="form-group half">
              <label class="form-label">{{ t('dialog.dataType') }}</label>
              <select v-model="formDataType" class="form-select" :disabled="isBit || isSaving">
                <option v-if="isBit" value="bool">Bool</option>
                <template v-else>
                  <option value="uint16">UInt16</option>
                  <option value="int16">Int16</option>
                  <option value="uint32">UInt32</option>
                  <option value="int32">Int32</option>
                  <option value="float32">Float32</option>
                </template>
              </select>
            </div>

            <div v-if="needsByteOrder" class="form-group half">
              <label class="form-label">{{ t('dialog.byteOrder') }}</label>
              <select v-model="formEndian" class="form-select" :disabled="isSaving">
                <option v-for="opt in ENDIAN_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('batchAdd.namePrefix') }}</label>
            <input v-model="namePrefix" type="text" class="form-input" :placeholder="t('batchAdd.namePrefixPlaceholder')" :disabled="isSaving" />
          </div>

          <div class="count-info">
            <span v-if="count > 50000" class="count-warn">{{ t('errors.rangeTooLarge') }}</span>
            <span v-else-if="newCount === 0" class="count-warn">{{ t('batchAdd.noneToAdd') }}</span>
            <template v-else>
              <span>{{ t('batchAdd.totalCount', { count }) }}</span>
              <span v-if="existingCount > 0" class="count-skip">{{ t('batchAdd.skipCount', { count: existingCount }) }}</span>
              <span>{{ t('batchAdd.willAdd', { count: newCount, addresses: newAddressCount }) }}</span>
            </template>
            <div v-if="hasTrailingOddAddress" class="count-skip">{{ t('batchAdd.oddRangeWarning') }}</div>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn btn-secondary" @click="$emit('close')" :disabled="isSaving">{{ t('common.cancel') }}</button>
          <button class="btn btn-primary" @click="handleConfirm" :disabled="!isValid || isSaving">
            {{ isSaving ? t('common.adding') : t('common.confirm') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal {
  border-radius: 8px;
  width: 420px;
  max-width: 90vw;
  max-height: 90vh;
  overflow-y: auto;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid var(--c-surface0);
}

.modal-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--c-text);
}

.btn-close {
  background: none;
  border: none;
  color: var(--c-overlay0);
  font-size: 20px;
  cursor: pointer;
  padding: 0 4px;
  line-height: 1;
}

.btn-close:hover {
  color: var(--c-text);
}

.modal-body {
  padding: 20px;
}

.form-row {
  display: flex;
  gap: 12px;
}

.form-group {
  margin-bottom: 16px;
}

.form-group.half {
  flex: 1;
}

.form-label {
  display: block;
  font-size: 13px;
  color: var(--c-overlay0);
  margin-bottom: 6px;
}

.form-input,
.form-select {
  width: 100%;
  padding: 8px 12px;
  background: var(--c-crust);
  border: 1px solid var(--c-surface1);
  border-radius: 6px;
  color: var(--c-text);
  font-size: 14px;
  box-sizing: border-box;
}

.form-input:focus,
.form-select:focus {
  outline: none;
  border-color: var(--c-blue);
}

.count-info {
  font-size: 13px;
  color: var(--c-subtext0);
  padding: 8px 0;
}

.count-info strong {
  color: var(--c-green);
}

.count-skip {
  color: var(--c-peach);
}

.count-warn {
  color: var(--c-red);
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 16px 20px;
  border-top: 1px solid var(--c-surface0);
}

.btn {
  padding: 8px 20px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}

.btn-primary {
  background: var(--c-blue);
  color: var(--c-base);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--c-surface1);
  color: var(--c-text);
}

.btn-secondary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
