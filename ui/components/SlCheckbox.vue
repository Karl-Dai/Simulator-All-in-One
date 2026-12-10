<script setup lang="ts">
const props = withDefaults(defineProps<{
  modelValue?: boolean
  disabled?: boolean
  indeterminate?: boolean
  label?: string
}>(), {
  modelValue: false,
  disabled: false,
  indeterminate: false,
  label: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

function onChange(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).checked)
}
</script>

<template>
  <label :class="['sl-checkbox', { 'is-checked': props.modelValue, 'is-disabled': props.disabled }]">
    <input
      type="checkbox"
      :checked="props.modelValue"
      :indeterminate.prop="Boolean(props.indeterminate)"
      :disabled="props.disabled"
      class="sl-checkbox__input"
      @change="onChange"
    />
    <span class="sl-checkbox__box" aria-hidden="true">
      <svg v-if="props.indeterminate" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M4 8h8" />
      </svg>
      <svg v-else-if="props.modelValue" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
      </svg>
    </span>
    <span v-if="props.label || $slots.default" class="sl-checkbox__label"><slot>{{ props.label }}</slot></span>
  </label>
</template>

<style scoped>
.sl-checkbox {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 13px;
  color: var(--text);
  user-select: none;
}

.sl-checkbox.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sl-checkbox__input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}

.sl-checkbox__box {
  width: 16px;
  height: 16px;
  flex: none;
  display: inline-grid;
  place-items: center;
  border-radius: 5px;
  border: 1px solid var(--c-surface1, var(--line));
  background: var(--glass-bg-strong, var(--surface));
  box-shadow: inset 0 1px 0 var(--glass-highlight, transparent);
  color: var(--on-brand);
  transition: border-color var(--duration-fast, 120ms), box-shadow var(--duration-fast, 120ms);
}

.sl-checkbox__box svg {
  width: 12px;
  height: 12px;
}

.sl-checkbox.is-checked .sl-checkbox__box {
  background: var(--brand);
  border-color: var(--brand);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25);
}

.sl-checkbox__input:focus-visible + .sl-checkbox__box {
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}
</style>
