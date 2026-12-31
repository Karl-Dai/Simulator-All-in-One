<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { Cable, Flame, Plug, RefreshCw, Unplug, X } from '@lucide/vue'
import SlButton from 'simlab-ui/components/SlButton.vue'
import StatusBadge from 'simlab-ui/components/StatusBadge.vue'
import MasterQuery from './MasterQuery.vue'
import SlavePoints from './SlavePoints.vue'
import TrafficLog from './TrafficLog.vue'
import { tr, type Settings, type Snapshot } from './bridge'

const settings = ref<Settings>()
const snapshot = shallowRef<Snapshot>()
const pending = ref(false)
const stale = ref(false)
const actionError = ref('')
const pollError = ref('')
const ports = ref<string[]>([])
const master = computed(() => settings.value?.role === 'master')
const config = computed(() => settings.value?.config)
const running = computed(() => snapshot.value?.running === true)
const connected = computed(() => snapshot.value?.connected === true)
const currentError = computed(() => actionError.value || pollError.value)
const status = computed(() => {
  if (stale.value) return tr('状态未知', 'Status unknown')
  if (connected.value) return tr('已连接', 'Connected')
  if (running.value) return master.value || !snapshot.value ? tr('状态未知', 'Status unknown') : tr('监听中', 'Listening')
  return tr('未连接', 'Disconnected')
})

let timer: ReturnType<typeof setInterval>
let refreshing = false
let actionGap = false
let revision = 0
// Snapshot reads are numbered; only the newest one may update the view or errors.
// A timer poll failure is stored in pollError, a user action or its follow-up
// failure in actionError. Every successful read clears pollError; actionError
// remains until the action succeeds again or the user dismisses it.
async function refresh(kind: 'poll' | 'action' | 'refresh' = 'refresh') {
  const current = ++revision
  refreshing = true
  try {
    const next = await window.go.fecbus.App.Snapshot()
    if (current !== revision) return
    snapshot.value = next
    stale.value = false
    pollError.value = ''
  } catch (error) {
    if (current !== revision) return
    stale.value = true
    if (kind === 'poll') pollError.value = String(error)
    else actionError.value = String(error)
  } finally {
    if (current === revision) refreshing = false
  }
}

// A user action owns its error slot. Its follow-up snapshot is blocked from the
// timer so a competing poll cannot replace the action's revision.
async function run(action: () => Promise<void>) {
  if (pending.value) return
  pending.value = true
  actionError.value = ''
  try {
    await action()
  } catch (error) {
    actionError.value = String(error)
    pending.value = false
    return
  }
  // Release pending before the snapshot read so controls update, and block the
  // timer during it so the poll cannot start a competing refresh.
  pending.value = false
  actionGap = true
  try {
    await refresh('action')
  } finally {
    actionGap = false
  }
}

async function loadPorts() {
  ports.value = await window.go.fecbus.App.Ports() || []
  if (config.value && !config.value.serial && ports.value.length) config.value.serial = ports.value[0]
}

function load() {
  void run(async () => {
    settings.value = await window.go.fecbus.App.Settings()
    clearInterval(timer)
    timer = setInterval(() => {
      if (!pending.value && !refreshing && !actionGap) void refresh('poll')
    }, 300)
  })
}

watch(() => config.value?.transport, transport => {
  if (transport === 'serial') void loadPorts().catch(error => { actionError.value = String(error) })
})
onMounted(load)
onUnmounted(() => clearInterval(timer))

function connect() {
  void run(async () => {
    const api = window.go.fecbus.App
    if (running.value) await api.Stop()
    else if (config.value) {
      const link = { ...config.value }
      if (link.transport === 'serial') {
        // Hidden TCP fields can be incomplete when switching modes.
        if (!Number.isInteger(link.port) || link.port < 1 || link.port > 65535) link.port = 14717
        if (!link.host) link.host = '127.0.0.1'
      }
      await api.Start(link)
      Object.assign(config.value, link)
    }
  })
}

function clear() {
  void run(() => window.go.fecbus.App.ClearLog())
}

function onChildError(message: string) {
  actionError.value = message
}

function onChildRefresh() {
  void refresh('refresh')
}
</script>

<template>
  <main>
    <header class="topbar row">
      <Flame class="brand" :size="23" />
      <h1>FECbus <template v-if="settings">{{ master ? tr('主站', 'Master') : tr('从站', 'Slave') }}</template></h1>
      <span class="standard">GB 4717—2024 · {{ tr('附录 C', 'Annex C') }}</span>
      <div class="spacer" />
      <span class="peer mono" :title="snapshot?.peer">{{ snapshot?.peer }}</span>
      <StatusBadge :label="status" :tone="connected && !stale ? 'success' : running ? 'warning' : 'neutral'" />
      <div class="counts mono">
        <span class="tx">TX {{ snapshot?.tx ?? 0 }}</span>
        <span class="rx">RX {{ snapshot?.rx ?? 0 }}</span>
        <span :class="{ danger: snapshot?.errors }">ERR {{ snapshot?.errors ?? 0 }}</span>
      </div>
    </header>
    <div v-if="currentError" class="failure row" role="alert">
      <span>{{ currentError }}</span>
      <SlButton v-if="!settings" size="sm" @click="load">{{ tr('重试', 'Retry') }}</SlButton>
      <SlButton v-else variant="ghost" size="sm" :aria-label="tr('关闭', 'Dismiss')" @click="actionError = ''; pollError = ''"><X :size="15" /></SlButton>
    </div>
    <template v-if="settings && config">
      <form class="connection row" @submit.prevent="connect">
        <fieldset class="row" :disabled="running || pending">
          <label><span><Cable :size="14" /> {{ tr('链路', 'Link') }}</span>
            <select v-model="config.transport" name="transport">
              <option value="tcp">{{ tr('TCP 透传', 'TCP tunnel') }}</option>
              <option value="serial">{{ tr('串口', 'Serial') }} · 8N1</option>
            </select>
          </label>
          <template v-if="config.transport === 'tcp'">
            <label class="endpoint">{{ master ? tr('目标地址', 'Remote host') : tr('监听地址', 'Bind address') }}
              <input v-model.trim="config.host" name="host" required spellcheck="false" />
            </label>
            <label>{{ tr('端口', 'Port') }}<input v-model.number="config.port" name="port" type="number" min="1" max="65535" required /></label>
          </template>
          <template v-else>
            <label class="endpoint">{{ tr('串口名称', 'Serial port') }}
              <input v-model.trim="config.serial" name="serial" list="ports" required spellcheck="false" />
              <datalist id="ports"><option v-for="port in ports" :key="port" :value="port" /></datalist>
            </label>
            <SlButton :title="tr('刷新串口', 'Refresh ports')" :aria-label="tr('刷新串口', 'Refresh ports')" @click="void run(loadPorts)"><RefreshCw :size="15" /></SlButton>
            <label>{{ tr('波特率', 'Baud rate') }}<select v-model.number="config.baud" name="baud">
              <option v-for="baud in [4800, 9600, 19200, 38400, 57600, 115200]" :key="baud" :value="baud">{{ baud }}</option>
            </select></label>
          </template>
          <label>{{ tr('从站地址', 'Slave ID') }}<input v-model.number="config.address" name="address" type="number" min="2" max="63" required /></label>
        </fieldset>
        <SlButton type="submit" :variant="running ? 'danger' : 'primary'" :loading="pending" :disabled="!snapshot">
          <template #icon><Unplug v-if="running" :size="15" /><Plug v-else :size="15" /></template>
          {{ running ? tr('停止', 'Stop') : !master && config.transport === 'tcp' ? tr('开始监听', 'Listen') : tr('连接', 'Connect') }}
        </SlButton>
      </form>
      <div v-if="snapshot" class="workspace">
        <aside>
          <MasterQuery v-if="master" :snapshot="snapshot" :pending="pending" @error="onChildError" @refresh="onChildRefresh" />
          <SlavePoints v-else :points="settings.points" :snapshot="snapshot" @error="onChildError" @refresh="onChildRefresh" />
        </aside>
        <TrafficLog :logs="snapshot.logs || []" :master="master" :running="running" @clear="clear" />
      </div>
    </template>
  </main>
</template>
