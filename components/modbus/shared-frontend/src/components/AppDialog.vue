<script setup lang="ts">
import SlDialog from 'simlab-ui/components/SlDialog.vue'
import SlInput from 'simlab-ui/components/SlInput.vue'
import { ref, watch, nextTick } from 'vue'
import { useDialogState } from '../composables/useDialog'
import { useI18n } from '../i18n'

const { t } = useI18n()
const { state, dialogConfirm, dialogCancel } = useDialogState()
const inputRef = ref<InstanceType<typeof SlInput> | null>(null)
const inputValue = ref('')

watch(() => state.value, async (current) => {
  if (current.visible && current.mode === 'prompt') {
    inputValue.value = state.value.defaultValue
    await nextTick()
    inputRef.value?.focus()
    inputRef.value?.select()
  }
})

function handleConfirm() {
  if (state.value.mode === 'prompt') {
    dialogConfirm(inputValue.value)
  } else {
    dialogConfirm()
  }
}

function confirmFromInput(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  handleConfirm()
}
</script>

<template>
  <SlDialog
    :open="state.visible"
    :title="state.title"
    :close-label="t('common.cancel')"
    @close="dialogCancel"
  >
    <p class="dialog-message">{{ state.message }}</p>
    <SlInput
      v-if="state.mode === 'prompt'"
      ref="inputRef"
      v-model="inputValue"
      class="dialog-input"
      type="text"
      @keydown.enter="confirmFromInput"
    />
    <template #actions>
      <button
        v-if="state.mode !== 'alert'"
        class="btn btn-secondary"
        @click="dialogCancel"
      >{{ t('common.cancel') }}</button>
      <button
        class="btn btn-primary"
        @click="handleConfirm"
      >{{ t('common.ok') }}</button>
    </template>
  </SlDialog>
</template>

<style scoped>
.dialog-message {
  font-size: 13px;
  color: var(--c-subtext1);
  line-height: 1.5;
  margin: 0 0 8px;
  word-break: break-word;
}

.dialog-input {
  width: 100%;
  margin-top: 4px;
}

.btn {
  padding: 7px 20px;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
}

.btn-primary {
  background: var(--c-blue);
  color: var(--c-base);
}

.btn-primary:hover {
  background: var(--c-sapphire);
}

.btn-secondary {
  background: var(--c-surface1);
  color: var(--c-text);
}

.btn-secondary:hover {
  background: var(--c-surface2);
}
</style>