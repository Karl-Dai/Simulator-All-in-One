<script setup lang="ts">
import { vModal } from 'shared-frontend'
import { ref, watch, computed } from 'vue'
import * as App from '../../wailsjs/go/main/App'
import { useI18n, useFcLabel, showAlert } from 'shared-frontend'
import {
  normalizeMutationMode,
  isBitArea,
  pointTypeSummary,
  boundsForDataType,
  defaultMutationFor,
  validateMutationParams,
  formatBoundNumber,
} from '../composables/useRegisterFormat'
import type { MutationMode, MutationConfig, RegisterDef } from '../composables/useRegisterFormat'

const { t } = useI18n()
const { registerTypeLabel } = useFcLabel()

interface Props {
  show: boolean
  register?: RegisterDef
  connectionId: string
  slaveId: number
}
const props = defineProps<Props>()
const emit = defineEmits<{ close: []; saved: [] }>()

const mode = ref<MutationMode>('increment')
const periodMs = ref(1000)
const step = ref(1)
const min = ref(0)
const max = ref(100)
const isSaving = ref(false)

// Coil / Discrete Input are single-bit: only flip applies.
const isBool = computed(() => !!props.register && isBitArea(props.register.RegisterType))
const isFloat = computed(() => props.register?.DataType === 'float32')
const isConfigured = computed(() => !!props.register?.Mutation?.Enabled)
const showStep = computed(() => !isBool.value && (mode.value === 'increment' || mode.value === 'decrement'))

const typeSummary = computed(() => props.register ? pointTypeSummary(props.register) : '')
const typeBounds = computed(() => props.register ? boundsForDataType(props.register.DataType) : boundsForDataType('uint16'))
const rangeHint = computed(() => {
  if (!props.register || isBool.value) return ''
  return t('mutation.typeRangeHint', {
    type: typeSummary.value,
    min: formatBoundNumber(typeBounds.value.min),
    max: formatBoundNumber(typeBounds.value.max),
  })
})

const validationError = computed(() => {
  if (!props.register) return ''
  const err = validateMutationParams(
    [props.register],
    isBool.value ? 'flip' : mode.value,
    periodMs.value,
    min.value,
    max.value,
    step.value,
  )
  return err ? t(err.key, err.params) : ''
})

watch(
  () => [props.show, props.register] as const,
  ([visible, reg]) => {
    if (!visible || !reg) return
    const m = reg.Mutation
    if (m) {
      mode.value = isBitArea(reg.RegisterType) ? 'flip' : normalizeMutationMode(m.Mode)
      periodMs.value = m.PeriodMS ?? 1000
      step.value = m.Step
      min.value = m.Min
      max.value = m.Max
    } else {
      const defaults = defaultMutationFor([reg])
      mode.value = defaults.mode
      periodMs.value = defaults.periodMs
      step.value = defaults.step
      min.value = defaults.min
      max.value = defaults.max
    }
  },
  { immediate: true }
)

const title = computed(() => {
  const r = props.register
  return r ? `${t('mutation.title')} — ${registerTypeLabel(r.RegisterType)} @ ${r.Address}` : t('mutation.title')
})

async function save() {
  if (!props.register || isSaving.value) return
  if (validationError.value) {
    await showAlert(validationError.value)
    return
  }
  const config: MutationConfig = {
    Enabled: true,
    Mode: isBool.value ? 'flip' : mode.value,
    PeriodMS: Math.round(periodMs.value),
    Step: step.value,
    Min: min.value,
    Max: max.value,
  }
  isSaving.value = true
  try {
    await App.SetPointMutation({
      ConnectionID: props.connectionId,
      SlaveID: props.slaveId,
      RegisterType: props.register.RegisterType,
      Address: props.register.Address,
      Config: config,
    })
    await App.SetMutationRunning(true)
    emit('saved')
    emit('close')
  } catch (e) {
    await showAlert(t('errors.operationFailed', { err: String(e) }))
  } finally {
    isSaving.value = false
  }
}

async function clear() {
  if (!props.register || isSaving.value) return
  isSaving.value = true
  try {
    await App.ClearPointMutation(props.connectionId, props.slaveId, props.register.RegisterType, props.register.Address)
    emit('saved')
    emit('close')
  } catch (e) {
    await showAlert(t('errors.operationFailed', { err: String(e) }))
  } finally {
    isSaving.value = false
  }
}

function handleBackdropClick(e: MouseEvent) {
  if ((e.target as HTMLElement).classList.contains('modal-backdrop') && !isSaving.value) emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="show" v-modal="() => { if (!isSaving) emit('close') }" class="modal-backdrop sl-scrim" @click="handleBackdropClick">
      <div class="modal sl-glass-strong">
        <div class="modal-header">
          <span class="modal-title">{{ title }}</span>
          <button class="btn-close" :disabled="isSaving" @click="$emit('close')">×</button>
        </div>

        <div class="modal-body">
          <div v-if="rangeHint" class="type-hint">{{ rangeHint }}</div>

          <div v-if="!isBool" class="form-group">
            <label class="form-label">{{ t('mutation.mode') }}</label>
            <select v-model="mode" class="form-select" :disabled="isSaving">
              <option value="increment">{{ t('mutation.modeIncrement') }}</option>
              <option value="decrement">{{ t('mutation.modeDecrement') }}</option>
              <option value="flip">{{ t('mutation.modeFlip') }}</option>
              <option value="random">{{ t('mutation.modeRandom') }}</option>
            </select>
          </div>
          <div v-else class="form-group">
            <div class="bool-hint">{{ t('mutation.boolHint') }}</div>
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('mutation.period') }}</label>
            <input v-model.number="periodMs" type="number" class="form-input" min="100" max="60000" step="100" :disabled="isSaving" />
          </div>

          <div v-if="!isBool" class="form-row">
            <div class="form-group">
              <label class="form-label">{{ t('mutation.min') }}</label>
              <input v-model.number="min" type="number" class="form-input" :step="isFloat ? 'any' : '1'" :disabled="isSaving" />
            </div>
            <div class="form-group">
              <label class="form-label">{{ t('mutation.max') }}</label>
              <input v-model.number="max" type="number" class="form-input" :step="isFloat ? 'any' : '1'" :disabled="isSaving" />
            </div>
          </div>

          <div v-if="!isBool && mode === 'flip'" class="bool-hint form-group">{{ t('mutation.flipRangeHint') }}</div>

          <div v-if="showStep" class="form-group">
            <label class="form-label">{{ t('mutation.step') }}</label>
            <input v-model.number="step" type="number" class="form-input" :min="isFloat ? '0' : '1'" :step="isFloat ? 'any' : '1'" :disabled="isSaving" />
          </div>

          <p v-if="validationError" class="validation-error" role="alert">{{ validationError }}</p>
        </div>

        <div class="modal-footer">
          <button v-if="isConfigured" class="btn btn-danger" :disabled="isSaving" @click="clear">{{ t('mutation.clear') }}</button>
          <button class="btn btn-secondary" :disabled="isSaving" @click="$emit('close')">{{ t('common.cancel') }}</button>
          <button class="btn btn-primary" :disabled="isSaving || !!validationError" @click="save">{{ t('mutation.enable') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 1000; }
.modal { border-radius: 8px; width: 400px; max-width: 90vw; max-height: 90vh; overflow-y: auto; }
.modal-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; border-bottom: 1px solid var(--c-surface0); }
.modal-title { font-size: 15px; font-weight: 600; color: var(--c-text); }
.btn-close { background: none; border: none; color: var(--c-overlay0); font-size: 20px; cursor: pointer; padding: 0 4px; line-height: 1; }
.btn-close:hover { color: var(--c-text); }
.modal-body { padding: 20px; }
.type-hint { margin-bottom: 14px; padding: 8px 10px; border-left: 2px solid var(--c-blue); border-radius: 3px; background: var(--c-mantle); color: var(--c-subtext0); font-size: 12px; }
.validation-error { margin: 0; color: var(--c-red); font-size: 12px; line-height: 1.4; }
.form-row { display: flex; gap: 12px; }
.form-row .form-group { flex: 1; }
.form-group { margin-bottom: 16px; }
.form-label { display: block; font-size: 13px; color: var(--c-overlay0); margin-bottom: 6px; }
.form-input, .form-select { width: 100%; padding: 8px 12px; background: var(--c-crust); border: 1px solid var(--c-surface1); border-radius: 6px; color: var(--c-text); font-size: 14px; box-sizing: border-box; }
.form-input:focus, .form-select:focus { outline: none; border-color: var(--c-blue); }
.bool-hint { font-size: 12px; color: var(--c-subtext0); }
.modal-footer { display: flex; justify-content: flex-end; gap: 8px; padding: 16px 20px; border-top: 1px solid var(--c-surface0); }
.btn { padding: 8px 20px; border: none; border-radius: 6px; cursor: pointer; font-size: 14px; }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-primary { background: var(--c-blue); color: var(--c-base); }
.btn-secondary { background: var(--c-surface1); color: var(--c-text); }
.btn-danger { background: var(--c-red); color: var(--c-base); margin-right: auto; }
</style>
