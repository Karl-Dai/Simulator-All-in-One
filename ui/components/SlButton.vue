<script setup lang="ts">
import { computed } from 'vue'
import { glassMode } from '../glass/capability'
import GlassLayer from '../glass/GlassLayer.vue'

export type SlButtonVariant = 'default' | 'secondary' | 'primary' | 'ghost' | 'danger'
export type SlButtonSize = 'sm' | 'md' | 'lg'

const props = withDefaults(defineProps<{
  variant?: SlButtonVariant
  size?: SlButtonSize
  pill?: boolean
  loading?: boolean
  disabled?: boolean
  glass?: 'css' | 'webgl'
  type?: 'button' | 'submit' | 'reset'
}>(), {
  variant: 'default',
  size: 'md',
  pill: false,
  loading: false,
  disabled: false,
  glass: 'css',
  type: 'button',
})

const useGlassSurface = computed(() =>
  props.variant === 'default' || props.variant === 'secondary' || props.variant === 'danger',
)
const useWebGL = computed(() => props.glass === 'webgl' && glassMode.value === 'webgl')
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
    :data-glass-host="useWebGL ? '' : undefined"
    :class="[
      'sl-btn',
      `sl-btn--${variant}`,
      `sl-btn--${size}`,
      {
        'sl-glass': useGlassSurface,
        'sl-btn--pill': pill,
        'is-loading': loading,
      },
    ]"
  >
    <GlassLayer
      v-if="useWebGL"
      :material="props.variant === 'primary' ? 'tinted' : 'clear'"
      :tint="0.55"
      :blur="6"
      :disabled="props.disabled || props.loading"
    />
    <slot name="glass" />
    <svg v-if="loading" class="sl-btn__spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="42" stroke-dashoffset="14" />
    </svg>
    <slot v-else name="icon" />
    <span v-if="$slots.default" class="sl-btn__label"><slot /></span>
  </button>
</template>

<style scoped>
.sl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 12px;
  border-radius: var(--radius-md, 6px);
  border: 1px solid var(--glass-border, var(--line));
  font-family: var(--font-ui);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  color: var(--text);
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
  transition: transform var(--duration-fast, 120ms) var(--ease-out, ease-out),
    border-color var(--duration-fast, 120ms),
    color var(--duration-fast, 120ms);
}

.sl-btn--sm {
  min-height: 26px;
  padding: 0 10px;
  font-size: 12px;
}

.sl-btn--lg {
  min-height: 36px;
  padding: 0 16px;
  font-size: 14px;
}

.sl-btn--pill {
  border-radius: var(--radius-pill, 999px);
}

.sl-btn--default:hover:not(:disabled),
.sl-btn--secondary:hover:not(:disabled) {
  background: var(--glass-control-hover, var(--hover));
  border-color: var(--c-surface1, var(--line));
}

.sl-btn--secondary {
  color: var(--secondary);
}

.sl-btn--primary {
  background: color-mix(in srgb, var(--brand) 90%, transparent);
  color: var(--on-brand);
  border-color: color-mix(in srgb, var(--brand) 75%, #000 25%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), 0 4px 14px color-mix(in srgb, var(--brand) 28%, transparent);
}

.sl-btn--primary:hover:not(:disabled) {
  background: var(--accent-hover, var(--brand));
}

.sl-btn--ghost {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  color: var(--secondary);
}

.sl-btn--ghost:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}

.sl-btn--danger {
  color: var(--danger);
}

.sl-btn--danger:hover:not(:disabled) {
  background: var(--danger-surface);
  border-color: color-mix(in srgb, var(--danger) 40%, transparent);
}

.sl-btn:not(:disabled):active {
  transform: scale(0.96);
}

.sl-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  transform: none;
}

.sl-btn:focus-visible {
  outline: none;
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

.sl-btn__label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sl-btn__spinner {
  width: 14px;
  height: 14px;
  flex: none;
  animation: sl-spin 0.85s linear infinite;
}

@keyframes sl-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .sl-btn {
    transition: none;
  }
  .sl-btn__spinner {
    animation: none;
  }
}
</style>
