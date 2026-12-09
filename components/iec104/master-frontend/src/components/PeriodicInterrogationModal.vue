<script setup lang="ts">
import { vModal } from 'simlab-ui/modal'
import { inject, ref } from 'vue'
import { invoke } from 'simlab-ui/configInvoke'
import { dialogKey } from '@shared/composables/useDialog'
import type { showAlert as ShowAlert, showConfirm as ShowConfirm } from '@shared/composables/useDialog'
import { useI18n } from '@shared/i18n'
import AppButton from '@shared/components/ui/AppButton.vue'
import AppCheckbox from '@shared/components/ui/AppCheckbox.vue'
import type { ConnectionInfo } from '../types'

const { t } = useI18n()
const { showAlert } = inject<{
  showAlert: typeof ShowAlert
  showConfirm: typeof ShowConfirm
}>(dialogKey)!
const refreshTree = inject<() => void>('refreshTree')!
const refreshData = inject<() => void>('refreshData', () => {})

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{
  (e: 'update:visible', v: boolean): void
  (e: 'updated', info: ConnectionInfo): void
}>()

const MAX_PERIOD_S = 86400
const GI_PRESETS = [0, 5, 10, 30, 60, 300]

const connId = ref<string | null>(null)
const targetLabel = ref('')
const commonAddresses = ref<number[]>([1])
const connState = ref('Disconnected')

const giEnabled = ref(false)
const giPeriod = ref<number>(30)
const ciEnabled = ref(false)
const ciPeriod = ref<number>(60)

const loading = ref(false)
const saving = ref(false)
const validationError = ref('')

function close() {
  if (saving.value) return
  emit('update:visible', false)
}

function applyGiPreset(seconds: number) {
  validationError.value = ''
  if (seconds <= 0) {
    giEnabled.value = false
  } else {
    giEnabled.value = true
    giPeriod.value = seconds
  }
}

async function openForConnection(id: string) {
  if (loading.value || saving.value) return
  loading.value = true
  validationError.value = ''
  try {
    const conns = await invoke<ConnectionInfo[]>('list_connections')
    const conn = conns.find((c) => c.id === id)
    if (!conn) return
    connId.value = conn.id
    targetLabel.value = `${conn.target_address}:${conn.port}`
    commonAddresses.value = conn.common_addresses?.length ? conn.common_addresses : [1]
    connState.value = conn.state
    const curGi = Number(conn.interrogate_period_s) || 0
    const curCi = Number(conn.counter_interrogate_period_s) || 0
    giEnabled.value = curGi > 0
    giPeriod.value = curGi > 0 ? curGi : 30
    ciEnabled.value = curCi > 0
    ciPeriod.value = curCi > 0 ? curCi : 60
    emit('update:visible', true)
  } catch (e) {
    await showAlert(String(e))
  } finally {
    loading.value = false
  }
}

function parsePeriod(enabled: boolean, raw: unknown): number | null {
  if (!enabled) return 0
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > MAX_PERIOD_S) return null
  return n
}

async function save(triggerGiNow = false) {
  if (saving.value || !connId.value) return
  validationError.value = ''
  const nextGi = parsePeriod(giEnabled.value, giPeriod.value)
  const nextCi = parsePeriod(ciEnabled.value, ciPeriod.value)
  if (nextGi === null || nextCi === null) {
    validationError.value = t('periodicModal.invalidPeriod')
    return
  }
  saving.value = true
  try {
    const info = await invoke<ConnectionInfo>('update_periodic_interrogation', {
      id: connId.value,
      interrogatePeriodS: nextGi,
      counterInterrogatePeriodS: nextCi,
    })
    if (triggerGiNow && connState.value === 'Connected' && nextGi > 0) {
      const cas = info?.common_addresses?.length ? info.common_addresses : commonAddresses.value
      await Promise.all(
        cas.map((ca) => invoke('send_interrogation', { id: connId.value, commonAddress: ca })),
      )
      refreshData()
    }
    emit('updated', info)
    emit('update:visible', false)
    refreshTree()
  } catch (e) {
    await showAlert(String(e))
  } finally {
    saving.value = false
  }
}

defineExpose({ openForConnection })
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog-pop">
      <div v-if="visible" v-modal="close" class="modal-backdrop dialog-blur" @mousedown.self="close">
        <div class="modal-box" data-testid="periodic-gi-modal">
          <div class="modal-title">{{ t('periodicModal.title') }}</div>
          <div class="target-summary">
            {{ t('periodicModal.targetHint', { target: targetLabel, cas: commonAddresses.join(', ') }) }}
          </div>
          <fieldset class="modal-fields" :disabled="saving">
            <div class="poll-card">
              <AppCheckbox v-model="giEnabled" data-testid="periodic-gi-enable" :label="t('periodicModal.enableGi')" />
              <div class="preset-row">
                <span class="preset-label">{{ t('periodicModal.quickPresets') }}</span>
                <button
                  v-for="sec in GI_PRESETS"
                  :key="sec"
                  type="button"
                  :class="['preset-chip', { active: sec === 0 ? !giEnabled : (giEnabled && giPeriod === sec) }]"
                  :data-testid="`gi-preset-${sec}`"
                  @click="applyGiPreset(sec)"
                >
                  {{ sec === 0 ? t('periodicModal.presetOff') : `${sec}s` }}
                </button>
              </div>
              <label v-if="giEnabled" class="form-label">
                <span>{{ t('periodicModal.giPeriod') }}</span>
                <input
                  v-model.number="giPeriod"
                  data-testid="periodic-gi-period"
                  class="form-input"
                  type="number"
                  min="1"
                  max="86400"
                  step="1"
                />
              </label>
            </div>

            <div class="poll-card">
              <AppCheckbox v-model="ciEnabled" data-testid="periodic-ci-enable" :label="t('periodicModal.enableCi')" />
              <label v-if="ciEnabled" class="form-label">
                <span>{{ t('periodicModal.ciPeriod') }}</span>
                <input
                  v-model.number="ciPeriod"
                  data-testid="periodic-ci-period"
                  class="form-input"
                  type="number"
                  min="1"
                  max="86400"
                  step="1"
                />
              </label>
            </div>

            <div v-if="validationError" class="form-error">{{ validationError }}</div>
            <div class="form-hint">{{ t('periodicModal.liveHint') }}</div>
          </fieldset>
          <div class="modal-footer">
            <AppButton :disabled="saving" @click="close">{{ t('common.cancel') }}</AppButton>
            <AppButton
              v-if="connState === 'Connected' && giEnabled"
              data-testid="periodic-save-and-send"
              :disabled="saving"
              @click="save(true)"
            >
              {{ t('periodicModal.saveAndTriggerGi') }}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="periodic-save"
              :disabled="saving"
              @click="save(false)"
            >
              {{ t('common.save') }}
            </AppButton>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.modal-box {
  background: var(--bg-app);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  padding: 20px;
  width: min(480px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: var(--shadow-lg);
}
.modal-title {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
}
.target-summary {
  font-size: 12px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}
.modal-fields {
  border: 0;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.poll-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.preset-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.preset-label {
  font-size: 11px;
  color: var(--text-muted);
  margin-right: 2px;
}
.preset-chip {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-app);
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.preset-chip:hover {
  border-color: var(--accent);
  color: var(--text-primary);
}
.preset-chip.active {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.form-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-muted);
}
.form-input {
  padding: 6px 10px;
  background: var(--bg-app);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: var(--text-md);
}
.form-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent);
}
.form-error {
  font-size: 12px;
  color: var(--danger);
}
.form-hint {
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.45;
}
.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
