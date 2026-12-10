<script setup lang="ts">
const props = withDefaults(defineProps<{
  modelValue?: boolean
  disabled?: boolean
  label?: string
}>(), {
  modelValue: false,
  disabled: false,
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
  <label :class="['sl-switch', { 'is-on': props.modelValue, 'is-disabled': props.disabled }]">
    <input
      type="checkbox"
      role="switch"
      :checked="props.modelValue"
      :aria-checked="Boolean(props.modelValue)"
      :disabled="props.disabled"
      class="sl-switch__input"
      @change="onChange"
    />
    <span class="sl-switch__track" aria-hidden="true">
      <span class="sl-switch__thumb" />
    </span>
    <span v-if="props.label || $slots.default" class="sl-switch__label"><slot>{{ props.label }}</slot></span>
  </label>
</template>

<style scoped>
.sl-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 13px;
  color: var(--text);
  user-select: none;
}

.sl-switch.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sl-switch__input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}

.sl-switch__track {
  position: relative;
  width: 34px;
  height: 20px;
  flex: none;
  border-radius: var(--radius-pill, 999px);
  background: var(--c-surface1, var(--line));
  border: 1px solid var(--glass-border, var(--line));
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.12);
  transition: border-color var(--duration-fast, 120ms);
}

.sl-switch__thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
  transition: transform var(--duration-fast, 120ms) var(--ease-out, ease-out);
}

.sl-switch.is-on .sl-switch__track {
  background: var(--brand);
  border-color: color-mix(in srgb, var(--brand) 75%, #000 25%);
}

.sl-switch.is-on .sl-switch__thumb {
  transform: translateX(14px);
}

.sl-switch__input:focus-visible + .sl-switch__track {
  box-shadow: var(--ring-glass, 0 0 0 2px var(--focus));
}

@media (prefers-reduced-motion: reduce) {
  .sl-switch__thumb {
    transition: none;
  }
}
</style>
