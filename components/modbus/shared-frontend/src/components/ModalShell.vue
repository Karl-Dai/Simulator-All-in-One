<script setup lang="ts">
import SlDialog from 'simlab-ui/components/SlDialog.vue'
import { useI18n } from '../i18n'
defineProps<{ title: string; subtitle?: string; wide?: boolean; busy?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
</script>
<template>
  <SlDialog
    :open="true"
    :title="title"
    :subtitle="subtitle"
    :wide="wide"
    :busy="busy"
    :close-label="t('common.close')"
    @close="emit('close')"
  >
    <div class="common-modal-body"><slot /></div>
    <template #actions>
      <div class="common-modal-actions">
        <slot name="actions"><button class="primary" :disabled="busy" @click="emit('close')">{{ t('common.close') }}</button></slot>
      </div>
    </template>
  </SlDialog>
</template>
<style scoped>
.common-modal-body { min-height: 0; }
.common-modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.common-modal-actions :deep(button) { padding: 7px 16px; color: var(--c-text); background: var(--c-surface0); border: 1px solid var(--c-surface1); border-radius: 5px; cursor: pointer; }
.common-modal-actions :deep(.primary) { background: var(--c-blue); color: var(--c-base); }
.common-modal-body :deep(label) { display: block; margin-bottom: 6px; color: var(--c-subtext1); }
.common-modal-body :deep(input:not([type=checkbox])), .common-modal-body :deep(select), .common-modal-body :deep(textarea) { width: 100%; padding: 8px 10px; margin-bottom: 12px; color: var(--c-text); background: var(--c-mantle); border: 1px solid var(--c-surface1); border-radius: 5px; font: inherit; }
.common-modal-body :deep(.error) { color: var(--c-red); white-space: pre-wrap; overflow-wrap: anywhere; }
.common-modal-body :deep(.hint) { color: var(--c-subtext0); line-height: 1.6; margin: 8px 0; }
</style>