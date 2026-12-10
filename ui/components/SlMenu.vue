<script setup lang="ts">
withDefaults(defineProps<{
  open?: boolean
  ariaLabel?: string
}>(), {
  open: true,
  ariaLabel: undefined,
})
</script>

<template>
  <div v-if="open" class="sl-menu sl-glass-strong" :aria-label="ariaLabel">
    <slot />
  </div>
</template>

<style scoped>
.sl-menu {
  border-radius: var(--radius-glass, 14px);
  padding: 6px;
  min-width: 188px;
  color: var(--text);
  font-family: var(--font-ui);
  font-size: 13px;
}
</style>
