<script setup lang="ts">
withDefaults(defineProps<{
  tag?: string
  flat?: boolean
  strong?: boolean
}>(), {
  tag: 'section',
  flat: false,
  strong: false,
})
</script>

<template>
  <component
    :is="tag"
    :class="[
      'sl-panel',
      flat ? 'sl-flat' : strong ? 'sl-glass-strong' : 'sl-glass',
    ]"
  >
    <slot />
  </component>
</template>

<style scoped>
.sl-panel {
  border-radius: var(--radius-glass, 14px);
}
</style>
