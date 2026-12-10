<script setup lang="ts">
import { computed, ref } from 'vue'
import { glassMode } from '../glass/capability'
import GlassLens from '../glass/GlassLens.vue'

export interface SlSegmentedOption {
  value: string | number
  label: string
  count?: number
  disabled?: boolean
}

const props = withDefaults(defineProps<{
  modelValue: string | number
  options: SlSegmentedOption[]
  ariaLabel?: string
  webgl?: boolean
  size?: 'sm' | 'md'
}>(), {
  ariaLabel: '',
  webgl: false,
  size: 'md',
})

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
}>()

const groupEl = ref<HTMLElement | null>(null)
const useWebGL = computed(() => props.webgl && glassMode.value === 'webgl')

function select(option: SlSegmentedOption) {
  if (option.disabled || option.value === props.modelValue) return
  emit('update:modelValue', option.value)
}

function onKeydown(event: KeyboardEvent, index: number) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const enabledIndices: number[] = []
  for (let i = 0; i < props.options.length; i++) {
    if (!props.options[i].disabled) enabledIndices.push(i)
  }
  if (!enabledIndices.length) return
  event.preventDefault()

  let nextIdx = index
  if (event.key === 'Home') {
    nextIdx = enabledIndices[0]
  } else if (event.key === 'End') {
    nextIdx = enabledIndices[enabledIndices.length - 1]
  } else {
    const pos = enabledIndices.indexOf(index)
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
    const base = pos >= 0 ? pos : 0
    nextIdx = enabledIndices[(base + step + enabledIndices.length) % enabledIndices.length]
  }

  const nextOpt = props.options[nextIdx]
  if (!nextOpt) return
  emit('update:modelValue', nextOpt.value)
  const buttons = groupEl.value?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
  buttons?.[nextIdx]?.focus()
}
</script>

<template>
  <div
    ref="groupEl"
    role="radiogroup"
    :aria-label="props.ariaLabel || undefined"
    :data-glass-host="useWebGL ? '' : undefined"
    :class="['sl-seg', 'sl-glass', `sl-seg--${props.size}`]"
  >
    <GlassLens v-if="useWebGL" :value="props.modelValue" />
    <slot name="lens" />
    <button
      v-for="(option, index) in props.options"
      :key="String(option.value)"
      type="button"
      role="radio"
      :aria-checked="option.value === props.modelValue"
      :disabled="option.disabled"
      :tabindex="option.value === props.modelValue ? 0 : -1"
      :class="['sl-seg__item', { 'is-selected': option.value === props.modelValue }]"
      @click="select(option)"
      @keydown="onKeydown($event, index)"
    >
      <span v-if="option.value === props.modelValue" data-glass-highlight="" class="sl-seg__highlight" aria-hidden="true" />
      <span class="sl-seg__label">
        <span>{{ option.label }}</span>
        <span v-if="option.count !== undefined" class="sl-seg__count">{{ option.count }}</span>
      </span>
    </button>
  </div>
</template>

<style scoped>
.sl-seg {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-pill, 999px);
}

.sl-seg__item {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-pill, 999px);
  background: transparent;
  color: var(--secondary);
  font-family: var(--font-ui);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--duration-fast, 120ms);
}

.sl-seg--sm .sl-seg__item {
  height: 22px;
  padding: 0 10px;
  font-size: 12px;
}

.sl-seg__item:hover:not(:disabled):not(.is-selected) {
  color: var(--text);
}

.sl-seg__item.is-selected {
  color: var(--text);
}

.sl-seg__item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sl-seg__item:focus-visible {
  outline: none;
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

.sl-seg__highlight {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-pill, 999px);
  background: var(--glass-bg-strong, var(--surface));
  border: 1px solid var(--glass-border, var(--line));
  box-shadow: inset 0 1px 0 var(--glass-highlight, transparent), 0 1px 3px rgb(0 0 0 / 0.12);
  pointer-events: none;
  transition: opacity var(--duration-fast, 120ms);
}

:global([data-glass-moving]) .sl-seg__highlight {
  opacity: 0;
}

.sl-seg__label {
  position: relative;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sl-seg__count {
  font-size: 11px;
  color: var(--muted);
}

.sl-seg__item.is-selected .sl-seg__count {
  color: var(--brand);
}
</style>
