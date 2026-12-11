<script setup lang="ts">
import { vModal } from 'shared-frontend'
import { ref, watch, computed } from 'vue'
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
  mode: 'add' | 'edit'
  register?: Register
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

// Form state
const formName = ref('')
const formAddress = ref<number | undefined>(0)
const formType = ref('holding_register')
const formDataType = ref('uint16')
const formEndian = ref('big')
const formComment = ref('')
const isSaving = ref(false)
const userEditedAddress = ref(false)

const isBit = computed(() => isBitArea(formType.value))
const needsByteOrder = computed(() => !isBit.value && is32BitType(formDataType.value))
const width = computed(() => pointWidth(formType.value, formDataType.value))

// Reset form when modal opens or mode/register changes
watch(
  () => [props.show, props.mode, props.register, props.defaultRegisterType] as const,
  ([visible]) => {
    if (!visible) return
    userEditedAddress.value = false
    if (props.mode === 'edit' && props.register) {
      formName.value = props.register.Name || ''
      formAddress.value = props.register.Address
      formType.value = props.register.RegisterType
      formDataType.value = isBitArea(props.register.RegisterType) ? 'bool' : props.register.DataType
      formEndian.value = props.register.Endian || 'big'
      formComment.value = props.register.Comment || ''
    } else {
      const initialArea = props.defaultRegisterType || 'holding_register'
      const initialDataType = isBitArea(initialArea) ? 'bool' : 'uint16'
      formName.value = ''
      formType.value = initialArea
      formDataType.value = initialDataType
      formEndian.value = 'big'
      formComment.value = ''
      formAddress.value = nextAvailableAddress(props.existingRegisters, initialArea, initialDataType) ?? 0
    }
  },
  { immediate: true }
)

// Keep DataType legal when switching between bit areas and register areas.
watch(formType, (area) => {
  if (isBitArea(area)) {
    formDataType.value = 'bool'
  } else if (formDataType.value === 'bool') {
    formDataType.value = 'uint16'
  }
  if (props.mode === 'add' && !userEditedAddress.value) {
    formAddress.value = nextAvailableAddress(props.existingRegisters, area, formDataType.value) ?? 0
  }
})

watch(formDataType, (dt) => {
  if (props.mode === 'add' && !userEditedAddress.value) {
    formAddress.value = nextAvailableAddress(props.existingRegisters, formType.value, dt) ?? formAddress.value
  }
})

const modalTitle = computed(() => (props.mode === 'add' ? t('registerEdit.addTitle') : t('registerEdit.editTitle')))

const addressValid = computed(() => {
  const addr = formAddress.value
  return typeof addr === 'number' && Number.isInteger(addr) && addr >= 0 && addr + width.value - 1 <= 65535
})

// Check the complete occupied range, not only the point's starting address.
const hasConflict = computed(() => {
  if (!addressValid.value || formAddress.value === undefined) return false
  const candidateStart = formAddress.value
  const candidateEnd = candidateStart + width.value - 1
  return props.existingRegisters.some((r) => {
    const isOriginal = props.mode === 'edit'
      && r.Address === props.register?.Address
      && r.RegisterType === props.register?.RegisterType
    if (isOriginal || r.RegisterType !== formType.value) return false
    const existingEnd = r.Address + pointWidth(r.RegisterType, r.DataType) - 1
    return candidateStart <= existingEnd && r.Address <= candidateEnd
  })
})

const addressSummary = computed(() => {
  if (!addressValid.value || formAddress.value === undefined) return ''
  if (width.value === 2) {
    return t('registerEdit.occupiedRange', { start: formAddress.value, end: formAddress.value + 1 })
  }
  return t('registerEdit.singleAddress', { addr: formAddress.value })
})

const canSubmit = computed(() => addressValid.value && !hasConflict.value && !isSaving.value)

async function handleConfirm() {
  if (formAddress.value === undefined || !addressValid.value || hasConflict.value) {
    await showAlert(t('registerEdit.conflictBody'))
    return
  }
  await save()
}

async function save() {
  if (formAddress.value === undefined || isSaving.value) return
  isSaving.value = true
  try {
    const request = {
      ConnectionID: props.connectionId,
      SlaveID: props.slaveId,
      Address: formAddress.value,
      RegisterType: formType.value,
      DataType: isBit.value ? 'bool' : formDataType.value,
      Endian: needsByteOrder.value ? formEndian.value : 'big',
      Name: formName.value,
      Comment: formComment.value,
    }
    if (props.mode === 'edit' && props.register) {
      await App.UpdateRegister({
        ...request,
        OriginalAddress: props.register.Address,
        OriginalRegisterType: props.register.RegisterType,
      })
    } else {
      await App.AddRegister({ ...request })
    }
    emit('saved')
    emit('close')
  } catch (e) {
    await showAlert(t('errors.operationFailed', { err: String(e) }))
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
        <!-- Header -->
        <div class="modal-header">
          <span class="modal-title">{{ modalTitle }}</span>
          <button class="btn-close" :disabled="isSaving" @click="$emit('close')">×</button>
        </div>

        <!-- Body -->
        <div class="modal-body">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">{{ t('table.type') }}</label>
              <select v-model="formType" class="form-select" :disabled="isSaving">
                <option value="coil">{{ t('table.coil') }} (Coil)</option>
                <option value="discrete_input">{{ t('table.discreteInput') }} (Discrete Input)</option>
                <option value="input_register">{{ t('table.inputRegister') }} (Input Register)</option>
                <option value="holding_register">{{ t('table.holdingRegister') }} (Holding Register)</option>
              </select>
            </div>

            <div class="form-group addr-group">
              <label class="form-label">{{ t('table.address') }}</label>
              <input
                v-model.number="formAddress"
                type="number"
                class="form-input"
                min="0"
                :max="width === 2 ? 65534 : 65535"
                step="1"
                :disabled="isSaving"
                @input="userEditedAddress = true"
              />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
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

            <div v-if="needsByteOrder" class="form-group">
              <label class="form-label">{{ t('dialog.byteOrder') }}</label>
              <select v-model="formEndian" class="form-select" :disabled="isSaving">
                <option v-for="opt in ENDIAN_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
              </select>
            </div>
          </div>

          <p v-if="hasConflict || !addressValid" class="field-error" role="alert">{{ t('registerEdit.conflictBody') }}</p>
          <p v-else-if="addressSummary" class="field-hint">
            {{ addressSummary }}
            <span v-if="isBit"> · {{ t('registerEdit.bitTypeHint') }}</span>
            <span v-else-if="!needsByteOrder"> · {{ t('registerEdit.word16Hint') }}</span>
          </p>

          <div class="form-group">
            <label class="form-label">{{ t('dialog.simpleName') }}</label>
            <input v-model="formName" type="text" class="form-input" :placeholder="t('registerEdit.namePlaceholder')" :disabled="isSaving" />
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('registerEdit.commentLabel') }}</label>
            <input v-model="formComment" type="text" class="form-input" :placeholder="t('registerEdit.commentPlaceholder')" :disabled="isSaving" />
          </div>
        </div>

        <!-- Footer -->
        <div class="modal-footer">
          <button class="btn btn-secondary" :disabled="isSaving" @click="$emit('close')">{{ t('common.cancel') }}</button>
          <button class="btn btn-primary" :disabled="!canSubmit" @click="handleConfirm">{{ t('common.confirm') }}</button>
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
  position: relative;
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

.form-row .form-group {
  flex: 1;
  min-width: 0;
}

.form-row .addr-group {
  flex: 0 0 120px;
}

.field-hint {
  margin: -6px 0 14px;
  font-size: 12px;
  color: var(--c-subtext0);
  line-height: 1.4;
}

.field-error {
  margin: -6px 0 14px;
  font-size: 12px;
  color: var(--c-red);
  line-height: 1.4;
}

.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.form-group {
  margin-bottom: 16px;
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

.btn-link {
  background: none;
  border: none;
  color: var(--c-blue);
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}

.btn-link:hover {
  text-decoration: underline;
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

.btn-secondary {
  background: var(--c-surface1);
  color: var(--c-text);
}

.btn-danger {
  background: var(--c-red);
  color: var(--c-base);
}

/* Conflict dialog */
.conflict-dialog {
  position: absolute;
  inset: 0;
  background: rgba(30, 30, 46, 0.97);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
}

.conflict-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--c-red);
  margin-bottom: 12px;
}

.conflict-body {
  font-size: 14px;
  color: var(--c-text);
  margin-bottom: 24px;
}

.conflict-footer {
  display: flex;
  gap: 12px;
}
</style>
