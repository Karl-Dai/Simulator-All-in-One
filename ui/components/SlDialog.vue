<script setup lang="ts">
import { computed, useId } from 'vue'
import { glassMode } from '../glass/capability'
import GlassLayer from '../glass/GlassLayer.vue'
import { vModal } from '../modal'
import SlButton from './SlButton.vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  subtitle?: string
  wide?: boolean
  busy?: boolean
  role?: 'dialog' | 'alertdialog'
  glass?: 'css' | 'webgl'
  closeLabel?: string
  teleport?: boolean
}>(), {
  subtitle: '',
  wide: false,
  busy: false,
  role: 'dialog',
  glass: 'css',
  closeLabel: 'Close',
  teleport: true,
})

const emit = defineEmits<{
  close: []
}>()

const titleId = useId()
const useWebGL = computed(() => props.glass === 'webgl' && glassMode.value === 'webgl')

function requestClose() {
  if (!props.busy) emit('close')
}
</script>

<template>
  <Teleport to="body" :disabled="!props.teleport">
    <div
      v-if="props.open"
      v-modal="requestClose"
      class="sl-dialog-backdrop sl-scrim"
      @mousedown.self="requestClose"
    >
      <section
        :role="props.role"
        aria-modal="true"
        :aria-labelledby="titleId"
        :data-glass-host="useWebGL ? '' : undefined"
        :class="['sl-dialog', 'sl-glass-strong', { 'sl-dialog--wide': props.wide }]"
      >
        <GlassLayer
          v-if="useWebGL"
          material="clear"
          :tint="0.78"
          :blur="16"
          except=".topbar, .workspace-footer, .sl-toast"
          :swell="false"
          :pull="false"
        />
        <slot name="glass" />
        <header class="sl-dialog__header">
          <div class="sl-dialog__titles">
            <h2 :id="titleId" class="sl-dialog__title">{{ props.title }}</h2>
            <p v-if="props.subtitle" class="sl-dialog__subtitle">{{ props.subtitle }}</p>
          </div>
          <div class="sl-dialog__header-actions">
            <slot name="header-extra" />
            <button
              type="button"
              class="sl-dialog__close"
              :disabled="props.busy"
              :aria-label="props.closeLabel"
              @click="requestClose"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <div class="sl-dialog__body">
          <slot />
        </div>

        <footer class="sl-dialog__footer">
          <slot v-if="$slots.footer" name="footer" />
          <slot v-else-if="$slots.actions" name="actions" />
          <SlButton v-else variant="primary" :disabled="props.busy" @click="requestClose">
            {{ props.closeLabel }}
          </SlButton>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.sl-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.sl-dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-xl, 20px);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
  overflow: hidden;
}

.sl-dialog--wide {
  width: min(820px, calc(100vw - 32px));
}

.sl-dialog__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--glass-border, var(--line));
}

.sl-dialog__titles {
  min-width: 0;
}

.sl-dialog__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.35;
}

.sl-dialog__subtitle {
  margin: 4px 0 0;
  color: var(--secondary);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.sl-dialog__header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.sl-dialog__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md, 6px);
  background: transparent;
  color: var(--secondary);
  cursor: pointer;
}

.sl-dialog__close svg {
  width: 16px;
  height: 16px;
}

.sl-dialog__close:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}

.sl-dialog__close:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sl-dialog__close:focus-visible {
  outline: none;
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

.sl-dialog__body {
  padding: 18px 20px;
  overflow: auto;
  min-height: 0;
}

.sl-dialog__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 20px;
  border-top: 1px solid var(--glass-border, var(--line));
}
</style>
