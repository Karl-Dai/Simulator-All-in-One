<script setup lang="ts">
import { computed, ref, useAttrs } from 'vue'

defineOptions({ inheritAttrs: false })

export interface SlSelectOption {
  value: string | number
  label: string
  disabled?: boolean
}

const props = withDefaults(defineProps<{
  modelValue?: string | number
  options?: SlSelectOption[]
  disabled?: boolean
  size?: 'sm' | 'md'
}>(), {
  modelValue: '',
  disabled: false,
  size: 'md',
})

const emit = defineEmits<{
  'update:modelValue': [value: string | number]
}>()

const attrs = useAttrs()
const selectEl = ref<HTMLSelectElement | null>(null)

const wrapperAttrs = computed(() => ({
  class: attrs.class,
  style: attrs.style,
}))

const selectAttrs = computed(() => {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(attrs)) {
    if (key !== 'class' && key !== 'style') out[key] = attrs[key]
  }
  return out
})

function onChange(event: Event) {
  const raw = (event.target as HTMLSelectElement).value
  const matched = props.options?.find((opt) => String(opt.value) === raw)
  emit('update:modelValue', matched ? matched.value : raw)
}

defineExpose({
  focus: () => selectEl.value?.focus(),
})
</script>

<template>
  <span v-bind="wrapperAttrs" :class="['sl-select', `sl-select--${props.size}`, { 'is-disabled': props.disabled }]">
    <select
      ref="selectEl"
      v-bind="selectAttrs"
      :value="props.modelValue"
      :disabled="props.disabled"
      class="sl-select__native"
      @change="onChange"
    >
      <option
        v-for="opt in props.options"
        :key="String(opt.value)"
        :value="opt.value"
        :disabled="opt.disabled"
      >
        {{ opt.label }}
      </option>
      <slot />
    </select>
    <svg class="sl-select__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  </span>
</template>

<style scoped>
.sl-select {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 100%;
}

.sl-select__native {
  appearance: none;
  width: 100%;
  min-height: 30px;
  padding: 5px 28px 5px 10px;
  border-radius: var(--radius-md, 6px);
  border: 1px solid var(--glass-border, var(--c-surface1));
  background: var(--glass-bg-strong, var(--surface));
  box-shadow: inset 0 1px 0 var(--glass-highlight, transparent);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
  cursor: pointer;
  transition: border-color var(--duration-fast, 120ms), box-shadow var(--duration-fast, 120ms);
}

.sl-select--sm .sl-select__native {
  min-height: 26px;
  padding: 3px 26px 3px 8px;
  font-size: 12px;
}

.sl-select__native:hover:not(:disabled):not(:focus) {
  border-color: var(--c-surface1, var(--line));
}

.sl-select__native:focus {
  outline: none;
  border-color: var(--focus);
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

.sl-select__native:disabled {
  background: var(--hover);
  color: var(--muted);
  cursor: not-allowed;
  opacity: 0.7;
}

.sl-select__chevron {
  position: absolute;
  right: 8px;
  width: 14px;
  height: 14px;
  color: var(--muted);
  pointer-events: none;
}
</style>
