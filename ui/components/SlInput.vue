<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(defineProps<{
  modelValue?: string | number
  type?: string
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  error?: boolean
  monospace?: boolean
  size?: 'sm' | 'md'
}>(), {
  modelValue: '',
  type: 'text',
  placeholder: '',
  disabled: false,
  invalid: false,
  error: false,
  monospace: false,
  size: 'md',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const inputEl = ref<HTMLInputElement | null>(null)

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}

defineExpose({
  focus: () => inputEl.value?.focus(),
  select: () => inputEl.value?.select(),
})
</script>

<template>
  <input
    ref="inputEl"
    :value="props.modelValue ?? ''"
    :type="props.type"
    :placeholder="props.placeholder"
    :disabled="props.disabled"
    :aria-invalid="props.invalid || props.error || undefined"
    :class="[
      'sl-input',
      `sl-input--${props.size}`,
      {
        'is-invalid': props.invalid || props.error,
        'is-mono': props.monospace,
      },
    ]"
    @input="onInput"
  />
</template>

<style scoped>
.sl-input {
  width: 100%;
  min-height: 30px;
  padding: 5px 10px;
  border-radius: var(--radius-md, 6px);
  border: 1px solid var(--glass-border, var(--c-surface1));
  background: var(--glass-bg-strong, var(--surface));
  box-shadow: inset 0 1px 0 var(--glass-highlight, transparent);
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
  line-height: 1.4;
  transition: border-color var(--duration-fast, 120ms), box-shadow var(--duration-fast, 120ms);
}

.sl-input--sm {
  min-height: 26px;
  padding: 3px 8px;
  font-size: 12px;
}

.sl-input.is-mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.sl-input::placeholder {
  color: var(--muted);
}

.sl-input:hover:not(:disabled):not(:focus) {
  border-color: var(--c-surface1, var(--line));
}

.sl-input:focus {
  outline: none;
  border-color: var(--focus);
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

.sl-input.is-invalid {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--danger) 18%, transparent);
}

.sl-input:disabled {
  background: var(--hover);
  color: var(--muted);
  cursor: not-allowed;
  opacity: 0.7;
}
</style>
