<script setup lang="ts">
import { computed } from 'vue'
import { glassMode } from '../glass/capability'
import GlassLayer from '../glass/GlassLayer.vue'
import SlButton from './SlButton.vue'

export type SlToastTone = 'neutral' | 'success' | 'warning' | 'danger'

const props = withDefaults(defineProps<{
  open: boolean
  message: string
  tone?: SlToastTone
  actionLabel?: string
  closeLabel?: string
  except?: string
  webgl?: boolean
}>(), {
  tone: 'neutral',
  actionLabel: '',
  closeLabel: 'Close',
  webgl: false,
})

const emit = defineEmits<{
  action: []
  close: []
}>()

const useWebGL = computed(() => props.webgl && glassMode.value === 'webgl')
</script>

<template>
  <div
    v-if="props.open"
    :role="props.tone === 'danger' ? 'alert' : 'status'"
    :aria-live="props.tone === 'danger' ? 'assertive' : 'polite'"
    :data-glass-host="useWebGL ? '' : undefined"
    :class="['sl-toast', 'sl-glass-strong', `sl-toast--${props.tone}`]"
  >
    <GlassLayer
      v-if="useWebGL"
      material="clear"
      :tint="0.68"
      :blur="12"
      :except="props.except"
      :swell="false"
      :pull="false"
    />
    <slot name="glass" />
    <span class="sl-toast__dot" aria-hidden="true" />
    <span class="sl-toast__message">{{ props.message }}</span>
    <SlButton
      v-if="props.actionLabel"
      variant="ghost"
      size="sm"
      pill
      @click="emit('action')"
    >
      {{ props.actionLabel }}
    </SlButton>
    <button
      type="button"
      class="sl-toast__close"
      :aria-label="props.closeLabel"
      @click="emit('close')"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.sl-toast {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: min(540px, calc(100vw - 32px));
  padding: 8px 10px 8px 14px;
  border-radius: var(--radius-pill, 999px);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
}

.sl-toast__dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: var(--muted);
}

.sl-toast--success .sl-toast__dot { background: var(--green); }
.sl-toast--warning .sl-toast__dot { background: var(--warning); }
.sl-toast--danger .sl-toast__dot { background: var(--danger); }

.sl-toast__message {
  min-width: 0;
  line-height: 1.4;
}

.sl-toast__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-pill, 999px);
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.sl-toast__close svg {
  width: 14px;
  height: 14px;
}

.sl-toast__close:hover {
  background: var(--hover);
  color: var(--text);
}

.sl-toast__close:focus-visible {
  outline: none;
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}
</style>
