<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { dataTypeLabel, ENDIAN_OPTIONS, is32BitType, ModalShell, useI18n } from 'shared-frontend'
import * as App from '../../wailsjs/go/main/App'
import type { ScanGroupInfo, ScanPoint } from '../types'

const props = defineProps<{ connectionId: string; group: ScanGroupInfo }>()
const emit = defineEmits<{ close: []; saved: [points: ScanPoint[]] }>()
const { t } = useI18n()
const original = ref<ScanPoint[]>([])
const draft = ref<ScanPoint[]>([])
const loading = ref(true)
const ready = ref(false)
const error = ref('')
const bitArea = computed(() => ['read_coils', 'read_discrete_inputs'].includes(props.group.Function))
const types = computed(() => bitArea.value ? ['bool'] : ['uint16', 'int16', 'uint32', 'int32', 'float32', 'bool'])
const newType = ref(bitArea.value ? 'bool' : 'uint16')
const newOrder = ref('big')
const page = ref(0)
const pageSize = 16
const pages = computed(() => Math.max(1, Math.ceil(draft.value.length / pageSize)))
const visible = computed(() => draft.value.slice(page.value * pageSize, (page.value + 1) * pageSize))
const end = computed(() => props.group.StartAddress + props.group.Quantity)

onMounted(async () => {
  try {
    const groups = await App.ListScanGroups(props.connectionId)
    const group = groups.find(g => g.ID === props.group.ID)
    if (!group) throw Error(t('dataTable.groupUnavailable'))
    original.value = group.Points ?? []
    draft.value = original.value.map(p => ({ ...p }))
    ready.value = true
  } catch (e) { error.value = String(e) }
  finally { loading.value = false }
})

function usedAddresses(): Set<number> | null {
  const used = new Set<number>()
  for (const point of draft.value) {
    const width = is32BitType(point.DataType) ? 2 : 1
    for (let i = 0; i < width; i++) {
      const address = point.Address + i
      if (!Number.isInteger(point.Address) || address < props.group.StartAddress || address >= end.value || used.has(address)) {
        error.value = t('dataTable.invalidPoint', { address: point.Address })
        return null
      }
      used.add(address)
    }
  }
  return used
}

function addPoints(fill: boolean) {
  error.value = ''
  const used = usedAddresses()
  if (!used) return
  const width = is32BitType(newType.value) ? 2 : 1
  const additions: ScanPoint[] = []
  for (let address = props.group.StartAddress; address + width <= end.value; address++) {
    if (used.has(address) || (width === 2 && used.has(address + 1))) continue
    additions.push({ Address: address, Name: '', DataType: newType.value, Endian: width === 2 ? newOrder.value : 'big' })
    if (!fill) break
    address += width - 1
  }
  if (!additions.length) { error.value = t('dataTable.noSpace'); return }
  page.value = Math.floor(draft.value.length / pageSize)
  draft.value = draft.value.concat(additions)
}

function remove(index: number) {
  draft.value.splice(page.value * pageSize + index, 1)
  page.value = Math.min(page.value, pages.value - 1)
  error.value = ''
}

async function save() {
  if (loading.value || !ready.value || !usedAddresses()) return
  loading.value = true
  error.value = ''
  const points = draft.value.map(p => ({ ...p, Endian: is32BitType(p.DataType) ? p.Endian || 'big' : 'big' }))
    .sort((a, b) => a.Address - b.Address)
  try {
    await App.SetScanPoints(props.connectionId, props.group.ID, original.value, points)
    emit('saved', points)
  } catch (e) { error.value = String(e) }
  finally { loading.value = false }
}
</script>

<template>
  <ModalShell :title="t('dataTable.configurePoints')" :subtitle="group.Name" :busy="loading" wide @close="emit('close')">
    <fieldset :disabled="loading || !ready">
      <div class="point-tools">
        <label>{{ t('dialog.dataType') }}
          <select v-model="newType"><option v-for="type in types" :key="type" :value="type">{{ dataTypeLabel(type) }}</option></select>
        </label>
        <label>{{ t('dialog.byteOrder') }}
          <select v-model="newOrder" :disabled="!is32BitType(newType)">
            <option v-for="o in ENDIAN_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
        </label>
        <button @click="addPoints(false)">{{ t('common.add') }}</button>
        <button @click="addPoints(true)">{{ t('dataTable.fillPoints') }}</button>
      </div>
      <table v-if="draft.length">
        <thead><tr><th>{{ t('table.address') }}</th><th>{{ t('dataTable.alias') }}</th><th>{{ t('dialog.dataType') }}</th><th>{{ t('dialog.byteOrder') }}</th><th></th></tr></thead>
        <tbody>
          <tr v-for="(point, i) in visible" :key="page * pageSize + i">
            <td><input v-model.number="point.Address" type="number" :min="group.StartAddress" :max="end - 1" :aria-label="t('table.address')" /></td>
            <td><input v-model="point.Name" :aria-label="t('dataTable.alias')" /></td>
            <td><select v-model="point.DataType" :aria-label="t('dialog.dataType')">
              <option v-for="type in types" :key="type" :value="type">{{ dataTypeLabel(type) }}</option>
            </select></td>
            <td><select v-if="is32BitType(point.DataType)" v-model="point.Endian" :aria-label="t('dialog.byteOrder')">
              <option v-for="o in ENDIAN_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select><span v-else>—</span></td>
            <td><button @click="remove(i)">{{ t('common.remove') }}</button></td>
          </tr>
        </tbody>
      </table>
      <div v-if="pages > 1" class="paging">
        <button :aria-label="t('scanDialog.previousPage')" :disabled="!page" @click="page--">‹</button> {{ page + 1 }} / {{ pages }}
        <button :aria-label="t('scanDialog.nextPage')" :disabled="page + 1 >= pages" @click="page++">›</button>
      </div>
    </fieldset>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <template #actions>
      <button :disabled="loading" @click="emit('close')">{{ t('common.cancel') }}</button>
      <button class="primary" :disabled="loading || !ready" @click="save">{{ t('common.save') }}</button>
    </template>
  </ModalShell>
</template>

<style scoped>
fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
.point-tools, .paging { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.point-tools label { min-width: 95px; margin: 0; }
.point-tools select { display: block; }
.point-tools select, td input, td select { margin: 2px 0 0 !important; }
button { padding: 6px 10px; color: var(--c-text); background: var(--c-surface0); border: 1px solid var(--c-surface1); border-radius: 4px; cursor: pointer; }
button:disabled { opacity: .55; cursor: default; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 3px 4px; }
td:first-child { width: 85px; }
td:last-child { width: 1%; white-space: nowrap; }
.paging { margin: 12px 0 0; align-items: center; justify-content: end; }
</style>
