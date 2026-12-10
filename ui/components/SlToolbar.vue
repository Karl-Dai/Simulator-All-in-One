<script setup lang="ts">
withDefaults(defineProps<{
  tag?: string
  strong?: boolean
}>(), {
  tag: 'div',
  strong: false,
})
</script>

<template>
  <component :is="tag" :class="['sl-toolbar', strong ? 'sl-glass-strong' : 'sl-glass']">
    <slot />
  </component>
</template>

<style scoped>
.sl-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: var(--radius-glass, 14px);
}
</style>
