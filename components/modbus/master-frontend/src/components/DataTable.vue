<script setup lang="ts">
import { ref, inject, watch, onMounted, onUnmounted, computed, type Ref } from 'vue'
import * as App from '../../wailsjs/go/main/App'
import { EventsOn } from '../../wailsjs/runtime/runtime'
import { useVirtualizer } from '@tanstack/vue-virtual'
import { formatAddress, isFloatFormat, useI18n, type ValueFormat } from 'shared-frontend'
import { scanRows } from '../scanPoints'
import ScanPointsDialog from './ScanPointsDialog.vue'
import type { ScanGroupInfo, RegisterValueDto, PollDataPayload, PollErrorPayload, ScanPoint } from '../types'

const { t } = useI18n()

const emit = defineEmits<{
  (e: 'register-select', regs: RegisterValueDto[]): void
}>()

const selectedConnectionId = inject<Ref<string | null>>('selectedConnectionId')!
const selectedScanGroup = inject<Ref<ScanGroupInfo | null>>('selectedScanGroup')!
const addrMode = inject<Ref<'hex' | 'dec'>>('addrMode')!
const dataRefreshKey = inject<Ref<number>>('dataRefreshKey', ref(0))

const values = ref<RegisterValueDto[]>([])
const selectedAddresses = ref<Set<number>>(new Set())
const lastClickedAddress = ref<number>(-1)
const searchFilter = ref('')
const lastUpdated = ref('')
const errorMsg = ref('')

const editingPoints = ref(false)
const refreshTree = inject<() => void>('refreshTree', () => {})
const displayFormat = ref<ValueFormat>('auto')

const formats: ValueFormat[] = ['auto', 'unsigned', 'signed', 'hex', 'binary', 'float32_abcd', 'float32_cdab', 'float32_badc', 'float32_dcba']
const formatLabels: Record<ValueFormat, string> = {
  auto: 'auto', unsigned: 'unsigned', signed: 'signed', hex: 'hex', binary: 'binary',
  float32_abcd: 'floatABCD', float32_cdab: 'floatCDAB', float32_badc: 'floatBADC', float32_dcba: 'floatDCBA',
}

let unlisten: (() => void) | null = null
let unlistenError: (() => void) | null = null
let pollTimer: number | null = null

// Server results for the selected scan group can arrive from three
// sources (poll events, cached reads, forced readback) and in any order.
// `resultSeq` increases for every accepted result; a request only applies
// when nothing newer has been accepted since it was issued.
let resultSeq = 0

function isSelected(connectionId: string | null | undefined, groupID: string | null | undefined) {
  return !!connectionId && !!groupID &&
    connectionId === selectedConnectionId.value &&
    groupID === selectedScanGroup.value?.ID
}

function applyResult(data: { Values: RegisterValueDto[]; Timestamp: string; Error?: string | null }, updateError: boolean) {
  resultSeq++
  values.value = data.Values
  lastUpdated.value = data.Timestamp
  if (updateError) errorMsg.value = data.Error ?? ''
  emitSelection()
}

function setupListeners() {
  if (unlisten) { unlisten(); unlisten = null }
  if (unlistenError) { unlistenError(); unlistenError = null }

  unlisten = EventsOn('master-poll-data', (event: PollDataPayload) => {
    const payload = event
    if (isSelected(payload.ConnectionID, payload.ScanGroupID)) {
      applyResult(payload.Result, true)
    }
  })

  unlistenError = EventsOn('master-poll-error', (event: PollErrorPayload) => {
    const payload = event
    if (isSelected(payload.ConnectionID, payload.ScanGroupID)) {
      resultSeq++
      errorMsg.value = payload.Error
    }
  })
}

function startPollTimer() {
  stopPollTimer()
  pollTimer = window.setInterval(async () => {
    await fetchCachedData()
  }, 2000)
}

function stopPollTimer() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
}

let selectionGeneration = 0
async function fetchCachedData(refresh = false) {
  const id = selectedConnectionId.value, groupID = selectedScanGroup.value?.ID, generation = selectionGeneration
  if (!id || !groupID) return
  const startedAt = ++resultSeq
  try {
    const data = await (refresh ? App.RefreshScanGroup(id, groupID) : App.GetPollData(id, groupID))
    if (generation !== selectionGeneration || !isSelected(id, groupID)) return
    if (!data) return
    // A newer connection, poll event, or readback already produced the current state.
    if (startedAt !== resultSeq) return
    applyResult(data, refresh || !!data.Error)
  } catch (e) {
    if (generation === selectionGeneration && isSelected(id, groupID) && startedAt === resultSeq) {
      errorMsg.value = String(e)
    }
  }
}

watch(dataRefreshKey, () => { void fetchCachedData(true) })

onMounted(setupListeners)
onUnmounted(() => { selectionGeneration++; unlisten?.(); unlistenError?.(); stopPollTimer() })

watch([selectedConnectionId, selectedScanGroup], async (_value, _old, onCleanup) => {
  const generation = ++selectionGeneration
  onCleanup(() => { selectionGeneration++; stopPollTimer() })
  resultSeq++
  selectedAddresses.value.clear()
  lastClickedAddress.value = -1
  editingPoints.value = false
  displayFormat.value = 'auto'
  values.value = []
  lastUpdated.value = ''
  errorMsg.value = ''
  emit('register-select', [])
  stopPollTimer()
  if (!selectedConnectionId.value || !selectedScanGroup.value) return
  await fetchCachedData()
  if (generation === selectionGeneration) startPollTimer()
}, { immediate: true })

const isBoolScanGroup = computed(() => ['read_coils', 'read_discrete_inputs'].includes(selectedScanGroup.value?.Function ?? ''))
const points = computed(() => selectedScanGroup.value?.Points ?? [])
const pointColumns = computed(() => points.value.length > 0 && displayFormat.value === 'auto')
const rows = computed(() => scanRows(values.value, points.value, displayFormat.value, isBoolScanGroup.value, selectedScanGroup.value?.StartAddress ?? 0))
const displayRows = computed(() => {
  const q = searchFilter.value.trim().toLowerCase()
  if (!q) return rows.value
  return rows.value.filter(row =>
    row.alias.toLowerCase().includes(q) || row.value.toLowerCase().includes(q) ||
    row.registers.some(r => String(r.Address).includes(q) || formatAddress(r.Address, 'hex').toLowerCase().includes(q)))
})

function pointsSaved(updated: ScanPoint[]) {
  if (selectedScanGroup.value) selectedScanGroup.value.Points = updated
  displayFormat.value = 'auto'
  clearSelection()
  refreshTree()
  editingPoints.value = false
}

// Virtual scrolling
const scrollContainerRef = ref<HTMLElement | null>(null)
const ROW_HEIGHT = 32

const rowVirtualizer = useVirtualizer(computed(() => ({
  count: displayRows.value.length,
  getScrollElement: () => scrollContainerRef.value,
  estimateSize: () => ROW_HEIGHT,
  overscan: 5,
})))

function fmtAddress(addr: number): string {
  return formatAddress(addr, addrMode.value)
}

function toggleAddrMode() {
  addrMode.value = addrMode.value === 'hex' ? 'dec' : 'hex'
}

function handleRowClick(index: number, event: MouseEvent | KeyboardEvent) {
  const address = displayRows.value[index]!.address
  const previous = displayRows.value.findIndex(row => row.address === lastClickedAddress.value)
  if (event.ctrlKey || event.metaKey) {
    if (selectedAddresses.value.has(address)) selectedAddresses.value.delete(address)
    else selectedAddresses.value.add(address)
  } else if (event.shiftKey && previous >= 0) {
    for (const row of displayRows.value.slice(Math.min(previous, index), Math.max(previous, index) + 1))
      selectedAddresses.value.add(row.address)
  } else {
    selectedAddresses.value = new Set([address])
  }
  lastClickedAddress.value = address
  emitSelection()
}

function emitSelection() {
  emit('register-select', displayRows.value.filter(row => selectedAddresses.value.has(row.address)).flatMap(row => row.registers))
}

function clearSelection() {
  selectedAddresses.value.clear()
  lastClickedAddress.value = -1
  emit('register-select', [])
}
watch([displayFormat, searchFilter], clearSelection)

const fcLabel = computed(() => {
  if (!selectedScanGroup.value) return ''
  const map: Record<string, string> = {
    read_coils: '0x Coils',
    read_discrete_inputs: '1x Discrete Inputs',
    read_holding_registers: '3x Holding Registers',
    read_input_registers: '4x Input Registers',
  }
  return map[selectedScanGroup.value.Function] || selectedScanGroup.value.Function
})

const valueColumnLabel = computed(() => isBoolScanGroup.value || displayFormat.value === 'auto'
  ? t('dialog.simpleValue') : t('formats.' + formatLabels[displayFormat.value]))
</script>

<template>
  <div class="data-table-container">
    <div v-if="!selectedScanGroup" class="empty-state">
      {{ t('valuePanel.selectScanGroup') }}
    </div>

    <template v-else>
      <div class="table-header">
        <span class="header-title" :title="`${selectedScanGroup.Name} - ${fcLabel}`">{{ selectedScanGroup.Name }} - {{ fcLabel }}</span>
        <span v-if="errorMsg" class="error-badge" :title="errorMsg">ERR</span>

        <!-- Format selector (only for register types, not booleans) -->
        <select v-if="!isBoolScanGroup" v-model="displayFormat" class="format-select">
          <option v-for="fmt in formats" :key="fmt" :value="fmt">{{ t('formats.' + formatLabels[fmt]) }}</option>
        </select>

        <button class="mode-btn" @click="editingPoints = true">{{ t('dataTable.configurePoints') }}</button>
        <ScanPointsDialog v-if="editingPoints && selectedConnectionId" :connection-id="selectedConnectionId" :group="selectedScanGroup"
          @close="editingPoints = false" @saved="pointsSaved" />

        <input
          v-model="searchFilter"
          class="search-input"
          type="text"
          :placeholder="t('registerTable.searchPlaceholder')"
        />
        <button class="mode-btn" @click="toggleAddrMode">{{ addrMode === 'hex' ? 'HEX' : 'DEC' }}</button>
        <span class="register-count">{{ t('table.itemCount', { count: displayRows.length }) }}</span>
      </div>

      <div v-if="errorMsg && values.length > 0" class="read-error" role="alert">{{ t('dataTable.readFailed', { error: errorMsg }) }}</div>
      <div v-if="values.length === 0 && !errorMsg" class="empty-state">
        <div>
          <div>{{ t('valuePanel.noData') }}</div>
          <div class="empty-hint">{{ t('dataTable.ensurePolling') }}</div>
        </div>
      </div>

      <div v-else-if="errorMsg && values.length === 0" class="empty-state">
        <div class="error-text">{{ errorMsg }}</div>
      </div>

      <div v-else ref="scrollContainerRef" class="table-scroll" :style="{ '--table-min-width': pointColumns ? '560px' : isBoolScanGroup ? '260px' : '430px' }">
        <table class="table">
          <colgroup>
            <col v-if="pointColumns" style="width: 130px" />
            <col style="width: 122px" />
            <col v-if="pointColumns" style="width: 116px" />
            <col v-if="!isBoolScanGroup" style="width: 120px" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th v-if="pointColumns" class="col-name">{{ t('dataTable.alias') }}</th>
              <th class="col-addr">{{ t('table.address') }}</th>
              <th v-if="pointColumns" class="col-type">{{ t('table.dataType') }}</th>
              <th v-if="!isBoolScanGroup && !isFloatFormat(displayFormat)" class="col-raw">{{ t('table.rawValue') }}</th>
              <th v-if="isFloatFormat(displayFormat)" class="col-raw">{{ t('table.rawBytes') }}</th>
              <th class="col-display">{{ valueColumnLabel }}</th>
            </tr>
          </thead>
        </table>
        <div class="virtual-body" :style="{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }">
          <div
            v-for="virtualRow in rowVirtualizer.getVirtualItems()"
            :key="displayRows[virtualRow.index]?.address ?? virtualRow.index"
            class="virtual-row" role="button" tabindex="0"
            :class="{ selected: selectedAddresses.has(displayRows[virtualRow.index].address) }"
            :style="{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: `${ROW_HEIGHT}px`,
              transform: `translateY(${virtualRow.start}px)`,
            }"
            @click="handleRowClick(virtualRow.index, $event)"
            @keydown.enter.prevent="handleRowClick(virtualRow.index, $event)"
            @keydown.space.prevent="handleRowClick(virtualRow.index, $event)"
          >
            <span v-if="pointColumns" class="vcol col-name" :title="displayRows[virtualRow.index].alias">{{ displayRows[virtualRow.index].alias || '—' }}</span>
            <span class="vcol col-addr">{{ displayRows[virtualRow.index].registers.map(r => fmtAddress(r.Address)).join('–') }}</span>
            <span v-if="pointColumns" class="vcol col-type">{{ displayRows[virtualRow.index].type }}</span>

            <!-- Bool -->
            <template v-if="isBoolScanGroup">
              <span class="vcol col-display">
                <span :class="['bool-value', displayRows[virtualRow.index].registers[0].RawValue !== 0 ? 'on' : 'off']">
                  {{ displayRows[virtualRow.index].registers[0].RawValue !== 0 ? 'ON' : 'OFF' }}
                </span>
              </span>
            </template>

            <!-- Register -->
            <template v-else>
              <span class="vcol col-raw">{{ displayRows[virtualRow.index].raw }}</span>
              <span class="vcol col-display">{{ displayRows[virtualRow.index].value }}</span>
            </template>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.virtual-row:focus-visible { outline: 2px solid var(--c-blue); outline-offset: -2px; }
.read-error { padding: 8px 12px; color: var(--c-red); font-size: 12px; overflow-wrap: anywhere; }
.data-table-container {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--c-subtext0);
  font-size: 13px;
  text-align: center;
}

.empty-hint {
  font-size: 11px;
  color: var(--c-subtext0);
  margin-top: 6px;
}

.Error-text {
  color: var(--c-red);
  font-size: 12px;
}

.Error-badge {
  font-size: 10px;
  background: var(--c-red);
  color: var(--c-on-accent);
  padding: 1px 6px;
  border-radius: 3px;
  font-weight: 600;
  cursor: help;
}

.table-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--c-surface0);
  flex-shrink: 0;
  background: var(--c-base);
}

.header-title {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  font-weight: 600;
  color: var(--c-blue);
  white-space: nowrap;
}

.format-select {
  flex: none;
  padding: 2px 6px;
  background: var(--c-control-bg);
  border: 1px solid var(--c-surface1);
  border-radius: 4px;
  color: var(--c-text);
  font-size: 11px;
  cursor: pointer;
}

.format-select:focus {
  outline: none;
  border-color: var(--c-blue);
}

.search-input {
  flex: 1 1 140px;
  min-width: min(140px, 100%);
  max-width: 160px;
  padding: 3px 8px;
  background: var(--c-control-bg);
  border: 1px solid var(--c-surface1);
  border-radius: 4px;
  color: var(--c-text);
  font-size: 12px;
  margin-left: auto;
}

.search-input:focus {
  outline: none;
  border-color: var(--c-blue);
}

.mode-btn {
  padding: 2px 8px;
  background: var(--c-control-bg);
  border: 1px solid var(--c-surface1);
  border-radius: 4px;
  color: var(--c-text);
  cursor: pointer;
  font-size: 11px;
  font-family: monospace;
}

.mode-btn:hover {
  background: var(--c-surface1);
}

.register-count {
  font-size: 11px;
  color: var(--c-subtext0);
  white-space: nowrap;
}

.table-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  contain: strict;
}

.table, .virtual-body {
  min-width: var(--table-min-width);
}

.table {
  position: sticky;
  top: 0;
  z-index: 1;
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 12px;
}

.table th {
  background: var(--c-mantle);
  color: var(--c-subtext0);
  font-weight: 500;
  padding: 6px 10px;
  text-align: left;
  border-bottom: 1px solid var(--c-surface0);
  z-index: 1;
}

.table tbody tr {
  cursor: pointer;
}

.table tbody tr:hover {
  background: var(--c-hover-bg);
}

.table tbody tr.selected {
  background: var(--c-selection-bg);
  color: var(--c-selection-text);
}

.table td {
  padding: 4px 10px;
  border-bottom: 1px solid var(--c-row-border);
}

.col-addr {
  font-family: var(--font-mono);
  width: 122px;
  color: var(--c-blue);
}

.table tbody tr.selected .col-addr {
  color: var(--c-selection-text);
}

.col-raw {
  font-family: monospace;
  width: 120px;
  color: var(--c-subtext0);
}

.col-display {
  font-family: var(--font-mono);
}

.bool-value {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 600;
}

.bool-value.on {
  background: var(--c-success-bg);
  color: var(--c-success-text);
}

.bool-value.off {
  background: var(--c-neutral-bg);
  color: var(--c-neutral-text);
}

/* Virtual rows */
.virtual-row {
  display: flex;
  align-items: center;
  cursor: pointer;
  font-size: 12px;
  border-bottom: 1px solid var(--c-row-border);
}

.virtual-row:hover {
  background: var(--c-hover-bg);
}

.virtual-row.selected {
  background: var(--c-selection-bg);
  color: var(--c-selection-text);
}

.virtual-row.selected .col-addr {
  color: var(--c-selection-text);
}

.vcol {
  padding: 4px 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.vcol.col-addr {
  flex: 0 0 122px;
  width: 122px;
  min-width: 122px;
}

.vcol.col-raw {
  flex: 0 0 120px;
  width: 120px;
  min-width: 120px;
  font-family: monospace;
  color: var(--c-subtext0);
}

.vcol.col-name { flex: 0 0 130px; }
.vcol.col-type { flex: 0 0 116px; }

.vcol.col-display {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
}
</style>
