<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref } from 'vue'
import { invoke } from 'simlab-ui/configInvoke'
import { listen } from '@tauri-apps/api/event'
import { useI18n } from '@shared/i18n'
import Toolbar from './components/Toolbar.vue'
import ConnectionTree from './components/ConnectionTree.vue'
import DataTable from './components/DataTable.vue'
import ValuePanel from './components/ValuePanel.vue'
import HistoryPanel from './components/HistoryPanel.vue'
import EventsPanel from './components/EventsPanel.vue'
import LogPanel from './components/LogPanel.vue'
import AppDialog from '@shared/components/AppDialog.vue'
import { masterContextKey, type MasterContext } from './inject'
import type {
  AddVariablesUnderNodeRequest,
  CentralTab,
  ConnectionInfo,
  CreateConnectionRequest,
  HistoryTarget,
  MonitoredNodeReq,
  MonitoredRow,
  MonitoredSnapshot,
  NodeGroupDto,
  PersistenceStatus,
} from './types'

const { t } = useI18n()

// ---------------------------------------------------------------------------
// Shared state
// ---------------------------------------------------------------------------

const connections = ref<ConnectionInfo[]>([])
const selectedConnectionId = ref<string | null>(null)
const selectedNodeId = ref<string | null>(null)
const groups = ref<NodeGroupDto[]>([])
const persistenceStatus = ref<PersistenceStatus>({ enabled: false, error: null })

const selectedConnection = computed<ConnectionInfo | null>(
  () => connections.value.find((c) => c.id === selectedConnectionId.value) ?? null,
)

// Monitoring data for the selected connection. Subscription rows come from the
// incremental `get_monitored_nodes_since` cursor; polling rows come from the
// separate full-snapshot `get_polling_nodes` command.
const subRows = ref<Map<string, MonitoredRow>>(new Map())
const pollRows = ref<Map<string, MonitoredRow>>(new Map())
// The cursor belongs to the currently displayed rows, not the connection ID.
// A new generation invalidates late replies even when switching A → B → A.
let monitorSeq = 0
let monitorEpoch = 0
let pollingEpoch: number | undefined

const monitoredRows = computed<Map<string, MonitoredRow>>(() => {
  const merged = new Map<string, MonitoredRow>(subRows.value)
  for (const [nodeId, row] of pollRows.value) merged.set(nodeId, row)
  return merged
})

const activeTab = ref<CentralTab>('data')
const historyTarget = ref<HistoryTarget | null>(null)
const logExpanded = ref(false)

const TREE_MIN_WIDTH = 200
const TREE_DEFAULT_WIDTH = 300
const treeWidth = ref(TREE_DEFAULT_WIDTH)
const viewportWidth = ref(window.innerWidth)
const treeMaxWidth = computed(() => Math.max(TREE_MIN_WIDTH, Math.min(720, viewportWidth.value - 320 - 360 - 8)))
const resizingTree = ref(false)
let treeDrag: { pointerId: number; startX: number; startWidth: number } | null = null

function setTreeWidth(width: number) {
  treeWidth.value = Math.max(TREE_MIN_WIDTH, Math.min(treeMaxWidth.value, Math.round(width)))
}

function startTreeResize(event: PointerEvent) {
  if (event.button !== 0 || treeDrag) return
  event.preventDefault()
  const handle = event.currentTarget as HTMLElement
  handle.focus()
  handle.setPointerCapture(event.pointerId)
  treeDrag = { pointerId: event.pointerId, startX: event.clientX, startWidth: treeWidth.value }
  resizingTree.value = true
}

function moveTreeResize(event: PointerEvent) {
  if (!treeDrag || event.pointerId !== treeDrag.pointerId) return
  setTreeWidth(treeDrag.startWidth + event.clientX - treeDrag.startX)
}

function stopTreeResize(event: PointerEvent) {
  if (!treeDrag || event.pointerId !== treeDrag.pointerId) return
  treeDrag = null
  resizingTree.value = false
  const handle = event.currentTarget as HTMLElement
  if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
}

function resizeTreeWithKeyboard(event: KeyboardEvent) {
  const step = event.shiftKey ? 50 : 10
  const widths: Record<string, number> = {
    ArrowLeft: treeWidth.value - step,
    ArrowRight: treeWidth.value + step,
    Home: TREE_MIN_WIDTH,
    End: treeMaxWidth.value,
  }
  const width = widths[event.key]
  if (width === undefined) return
  event.preventDefault()
  setTreeWidth(width)
}

function handleWindowResize() {
  viewportWidth.value = window.innerWidth
  setTreeWidth(treeWidth.value)
}

// ---------------------------------------------------------------------------
// Backend actions
// ---------------------------------------------------------------------------

async function refreshConnections(): Promise<void> {
  try {
    const list = await invoke<ConnectionInfo[]>('list_connections')
    connections.value = list
    if (selectedConnectionId.value && !list.some((c) => c.id === selectedConnectionId.value)) {
      selectConnection(null)
    }
    if (historyTarget.value && !list.some((c) => c.id === historyTarget.value!.connection_id)) {
      historyTarget.value = null
      if (activeTab.value === 'history') activeTab.value = 'data'
    }
    if (!selectedConnectionId.value && list[0]) selectConnection(list[0].id)
  } catch (error) {
    console.warn('list_connections failed', error)
  }
}

async function refreshGroups(): Promise<void> {
  try {
    groups.value = await invoke<NodeGroupDto[]>('list_groups')
  } catch (error) {
    console.warn('list_groups failed', error)
  }
}

async function refreshPersistenceStatus(): Promise<void> {
  try {
    persistenceStatus.value = await invoke<PersistenceStatus>('get_persistence_status')
  } catch (error) {
    persistenceStatus.value = { enabled: false, error: String(error) }
  }
}

function selectConnection(id: string | null): void {
  if (id === selectedConnectionId.value) return
  selectedConnectionId.value = id
  selectedNodeId.value = null
  subRows.value = new Map()
  pollRows.value = new Map()
  restartMonitor(id)
}

function restartMonitor(id: string | null) {
  if (id !== selectedConnectionId.value) return
  monitorEpoch++
  monitorSeq = 0
  if (id) void pollMonitor()
}

function selectNode(id: string | null): void {
  selectedNodeId.value = id
}

function applyConnectionState(id: string, state: string): void {
  const conn = connections.value.find((c) => c.id === id)
  if (conn) conn.state = state
}

async function connect(connId: string): Promise<void> {
  await invoke('connect', { connectionId: connId })
  restartMonitor(connId)
}

async function disconnect(connId: string): Promise<void> {
  await invoke('disconnect', { connectionId: connId })
  restartMonitor(connId)
}

async function deleteConnection(connId: string): Promise<void> {
  await invoke('delete_connection', { connectionId: connId })
  if (selectedConnectionId.value === connId) selectConnection(null)
  if (historyTarget.value?.connection_id === connId) {
    historyTarget.value = null
    if (activeTab.value === 'history') activeTab.value = 'data'
  }
  await Promise.all([refreshConnections(), refreshGroups()])
}

async function createConnection(request: CreateConnectionRequest): Promise<ConnectionInfo> {
  const conn = await invoke<ConnectionInfo>('create_connection', { request })
  await refreshConnections()
  return conn
}

async function loadProject(path: string): Promise<void> {
  await invoke('load_project', { path })
  selectConnection(null)
  activeTab.value = 'data'
  historyTarget.value = null
  await Promise.all([refreshConnections(), refreshGroups()])
}

async function saveProject(path: string): Promise<void> {
  await invoke('save_project', { path })
}

async function renameConnection(connId: string, name: string): Promise<void> {
  await invoke('rename_connection', { connectionId: connId, name })
  const conn = connections.value.find((c) => c.id === connId)
  if (conn) conn.name = name
}

async function addMonitoredNodes(connId: string, nodes: MonitoredNodeReq[]): Promise<void> {
  await invoke('add_monitored_nodes', { connectionId: connId, nodes })
  restartMonitor(connId)
}

async function addVariablesUnderNode(connId: string, request: AddVariablesUnderNodeRequest): Promise<void> {
  await invoke('add_variables_under_node', { connectionId: connId, request })
  restartMonitor(connId)
}

async function removeMonitoredNodes(connId: string, nodeIds: string[]): Promise<void> {
  await invoke('remove_monitored_nodes', { connectionId: connId, nodeIds })
  if (connId !== selectedConnectionId.value) return
  for (const id of nodeIds) {
    subRows.value.delete(id)
    pollRows.value.delete(id)
  }
  restartMonitor(connId)
}

async function createGroup(name: string): Promise<void> {
  groups.value = await invoke<NodeGroupDto[]>('create_group', { name })
}

async function deleteGroup(id: string): Promise<void> {
  groups.value = await invoke<NodeGroupDto[]>('delete_group', { id })
}

async function addToGroup(groupId: string, nodeIds: string[]): Promise<void> {
  groups.value = await invoke<NodeGroupDto[]>('add_to_group', { groupId, nodeIds })
}

function openHistory(connId: string, nodeId: string, displayName: string): void {
  historyTarget.value = { connection_id: connId, node_id: nodeId, display_name: displayName }
  activeTab.value = 'history'
}

function setActiveTab(tab: CentralTab): void {
  activeTab.value = tab
}

// ---------------------------------------------------------------------------
// Monitoring poll
// ---------------------------------------------------------------------------

async function pollMonitor(): Promise<void> {
  const connId = selectedConnectionId.value
  const epoch = monitorEpoch
  if (!connId || pollingEpoch === epoch) return
  pollingEpoch = epoch
  try {
    const [subscription, polling] = await Promise.allSettled([
      invoke<MonitoredSnapshot>('get_monitored_nodes_since', { connectionId: connId, seq: monitorSeq }),
      invoke<MonitoredRow[]>('get_polling_nodes', { connectionId: connId }),
    ])
    if (epoch !== monitorEpoch) return

    // A disconnected source may fail independently of the other one.
    if (subscription.status === 'fulfilled') {
      const snap = subscription.value
      if (!snap.full && snap.seq < monitorSeq) {
        // The subscription manager was recreated. Request its baseline next.
        monitorSeq = 0
      } else {
        if (snap.full) {
          subRows.value = new Map(snap.nodes.map(n => [n.node_id, n]))
        } else {
          for (const n of snap.nodes) subRows.value.set(n.node_id, n)
        }
        monitorSeq = snap.seq
      }
    }
    if (polling.status === 'fulfilled' && (polling.value.length || pollRows.value.size)) {
      pollRows.value = new Map(polling.value.map(n => [n.node_id, n]))
    }
  } finally {
    if (pollingEpoch === epoch) pollingEpoch = undefined
  }
}

let monitorTimer: number | null = null
let persistenceTimer: number | null = null
let unlistenConnState: (() => void) | null = null

onMounted(async () => {
  handleWindowResize()
  window.addEventListener('resize', handleWindowResize)
  await Promise.all([refreshConnections(), refreshGroups(), refreshPersistenceStatus()])

  unlistenConnState = await listen<{ id: string; state: string }>('connection-state', (event) => {
    applyConnectionState(event.payload.id, event.payload.state)
  })

  monitorTimer = window.setInterval(pollMonitor, 500)
  persistenceTimer = window.setInterval(refreshPersistenceStatus, 2000)
})

onUnmounted(() => {
  monitorEpoch++
  window.removeEventListener('resize', handleWindowResize)
  unlistenConnState?.()
  if (persistenceTimer !== null) clearInterval(persistenceTimer)
  if (monitorTimer !== null) {
    clearInterval(monitorTimer)
    monitorTimer = null
  }
})

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const context: MasterContext = {
  persistenceStatus,
  connections,
  selectedConnectionId,
  selectedConnection,
  selectedNodeId,
  groups,
  monitoredRows,
  activeTab,
  historyTarget,
  refreshConnections,
  refreshGroups,
  selectConnection,
  selectNode,
  applyConnectionState,
  connect,
  disconnect,
  deleteConnection,
  createConnection,
  renameConnection,
  loadProject,
  saveProject,
  addMonitoredNodes,
  addVariablesUnderNode,
  removeMonitoredNodes,
  createGroup,
  deleteGroup,
  addToGroup,
  openHistory,
  setActiveTab,
}

provide(masterContextKey, context)

// Log panel expands to a fixed height in the grid.
const gridRows = computed(() => `${viewportWidth.value <= 900 ? 'auto minmax(280px, 1fr) 220px' : '42px minmax(0, 1fr)'} ${logExpanded.value ? '280px' : '32px'}`)
</script>

<template>
  <div class="app-layout sl-backdrop" :class="{ 'resizing-tree': resizingTree }"
    :style="{ gridTemplateRows: gridRows, gridTemplateColumns: `${treeWidth}px 8px minmax(0, 1fr) 320px` }">
    <header class="toolbar-area sl-glass">
      <Toolbar />
    </header>

    <aside id="connection-tree" class="tree-area">
      <ConnectionTree />
    </aside>

    <div class="tree-resizer" role="separator" tabindex="0" aria-orientation="vertical"
      aria-controls="connection-tree" :aria-label="t('app.resizeTree')" :title="t('app.resizeTreeHint')"
      :aria-valuemin="TREE_MIN_WIDTH" :aria-valuemax="treeMaxWidth" :aria-valuenow="treeWidth"
      @pointerdown="startTreeResize" @pointermove="moveTreeResize"
      @pointerup="stopTreeResize" @pointercancel="stopTreeResize" @lostpointercapture="stopTreeResize"
      @keydown="resizeTreeWithKeyboard" @dblclick="setTreeWidth(TREE_DEFAULT_WIDTH)" />

    <main class="content-area">
      <div class="tab-bar">
        <button :class="['tab-btn', { active: activeTab === 'data' }]" @click="setActiveTab('data')">
          {{ t('dataTable.title') }}
        </button>
        <button :class="['tab-btn', { active: activeTab === 'history' }]" @click="setActiveTab('history')">
          {{ t('history.title') }}
        </button>
        <button :class="['tab-btn', { active: activeTab === 'events' }]" @click="setActiveTab('events')">
          {{ t('events.title') }}
        </button>
      </div>
      <div class="tab-body">
        <DataTable v-show="activeTab === 'data'" />
        <HistoryPanel v-show="activeTab === 'history'" />
        <EventsPanel v-show="activeTab === 'events'" />
      </div>
    </main>

    <aside class="panel-area">
      <ValuePanel />
    </aside>

    <footer class="log-area">
      <LogPanel :expanded="logExpanded" @toggle="logExpanded = !logExpanded" />
    </footer>

    <AppDialog />
  </div>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html,
body,
#app {
  height: 100%;
  width: 100%;
  overflow: hidden;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
  background: var(--c-crust);
  color: var(--c-text);
}

*::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}
*::-webkit-scrollbar-track {
  background: var(--c-mantle);
}
*::-webkit-scrollbar-thumb {
  background: var(--c-surface0);
  border-radius: 5px;
  border: 2px solid var(--c-mantle);
}
*::-webkit-scrollbar-thumb:hover {
  background: var(--c-surface1);
}
*::-webkit-scrollbar-corner {
  background: var(--c-mantle);
}
* {
  scrollbar-color: var(--c-surface0) var(--c-mantle);
  scrollbar-width: thin;
}

:focus {
  outline: none;
}
:focus-visible {
  outline: 2px solid var(--c-blue);
  outline-offset: 1px;
  border-radius: 2px;
}

.app-layout {
  display: grid;
  grid-template-areas:
    'toolbar toolbar toolbar toolbar'
    'tree tree-resizer content panel'
    'log log log log';
  height: 100vh;
  width: 100vw;
}

.toolbar-area {
  grid-area: toolbar;
}

.tree-area {
  grid-area: tree;
  background: var(--c-mantle);
  overflow: hidden;
  min-width: 0;
}

.tree-resizer {
  grid-area: tree-resizer;
  cursor: col-resize;
  touch-action: none;
  background: var(--c-mantle);
  border-inline: 1px solid var(--c-surface0);
}
.tree-resizer:hover,
.tree-resizer:focus-visible,
.resizing-tree .tree-resizer {
  background: var(--c-blue);
}
.resizing-tree,
.resizing-tree * {
  cursor: col-resize !important;
  user-select: none;
}

.content-area {
  grid-area: content;
  background: var(--c-crust);
  overflow: hidden;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.panel-area {
  grid-area: panel;
  background: var(--c-mantle);
  overflow: hidden;
  border-left: 1px solid var(--c-surface0);
}

.log-area {
  grid-area: log;
  background: var(--c-base);
  border-top: 1px solid var(--c-surface0);
  overflow: hidden;
}

.tab-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 8px;
  height: 34px;
  background: var(--c-base);
  border-bottom: 1px solid var(--c-surface0);
  flex: none;
}

.tab-btn {
  padding: 4px 12px;
  border: none;
  background: transparent;
  color: var(--c-subtext0);
  cursor: pointer;
  font-size: 12px;
  border-radius: 4px;
}
.tab-btn:hover {
  background: var(--c-surface0);
}
.tab-btn.active {
  background: var(--c-blue);
  color: var(--c-base);
}

.tab-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.tab-body > * {
  flex: 1;
  min-height: 0;
}
@media (max-width: 900px) {
  .app-layout {
    grid-template-columns: 200px 8px minmax(0, 1fr) !important;
    grid-template-areas: 'toolbar toolbar toolbar' 'tree tree-resizer content' 'panel panel panel' 'log log log';
    overflow-y: auto;
  }
  .panel-area { border-left: 0; border-top: 1px solid var(--c-surface0); }
  .tab-bar { flex-wrap: wrap; height: auto; min-height: 34px; }
}
</style>
