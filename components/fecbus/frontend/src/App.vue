<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { Cable, Flame, Plug, RefreshCw, Unplug, X } from '@lucide/vue'
import SlButton from 'simlab-ui/components/SlButton.vue'
import StatusBadge from 'simlab-ui/components/StatusBadge.vue'
import { installConfigurationClose } from 'simlab-ui/configClose'
import MasterQuery from './MasterQuery.vue'
import SlavePoints from './SlavePoints.vue'
import TrafficLog from './TrafficLog.vue'
import { tr, type Settings, type Snapshot } from './bridge'

const settings = ref<Settings>()
const snapshot = shallowRef<Snapshot>()
const editor = ref<InstanceType<typeof SlavePoints>>()
const pending = ref(false)
const failure = ref('')
const ports = ref<string[]>([])
const master = computed(() => settings.value?.role === 'master')
const config = computed(() => settings.value?.config)
const running = computed(() => snapshot.value?.running === true)
const connected = computed(() => snapshot.value?.connected === true)
const status = computed(() => {
  if (connected.value) return tr('已连接', 'Connected')
  if (running.value) return tr('监听中', 'Listening')
  return tr('未连接', 'Disconnected')
})

let timer: ReturnType<typeof setInterval>
let stopClose: (() => void) | undefined
let refreshing = false
let revision = 0

async function refresh() {
  const current = ++revision
  refreshing = true
  try {
    const next = await window.go.fecbus.App.Snapshot()
    if (current === revision) snapshot.value = next
  } catch (error) {
    if (current === revision) {
      if (snapshot.value) snapshot.value = { ...snapshot.value, connected: false }
      failure.value = String(error)
    }
  } finally {
    if (current === revision) refreshing = false
  }
}

async function run(action: () => Promise<void>) {
  if (pending.value) return
  pending.value = true
  failure.value = ''
  try {
    await action()
    await refresh()
  } catch (error) {
    failure.value = String(error)
  } finally {
    pending.value = false
  }
}

async function loadPorts() {
  ports.value = await window.go.fecbus.App.Ports() || []
  if (config.value && !config.value.serial && ports.value.length) config.value.serial = ports.value[0]
}

function load() {
  void run(async () => {
    const api = window.go.fecbus.App
    const next = await api.Settings()
    if (next.role === 'slave') {
      stopClose = await installConfigurationClose(
        confirm => window.runtime.EventsOn('saio-before-close', () => {
          if (editor.value) editor.value.requestClose(confirm)
          else confirm()
        }),
        () => api.ConfirmConfigurationClose(),
        () => api.EnableConfigurationClose()
      )
    }
    settings.value = next
    clearInterval(timer)
    timer = setInterval(() => {
      if (!pending.value && !refreshing) void refresh()
    }, 300)
  })
}

watch(() => config.value?.transport, transport => {
  if (transport === 'serial') void loadPorts().catch(error => { failure.value = String(error) })
})
onMounted(load)
onUnmounted(() => {
  clearInterval(timer)
  stopClose?.()
})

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
</script>

<template>
  <main>
    <header class="topbar row">
      <Flame class="brand" :size="23" />
      <h1>FECbus <template v-if="settings">{{ master ? tr('主站', 'Master') : tr('从站', 'Slave') }}</template></h1>
      <span class="standard">GB 4717—2024 · {{ tr('附录 C', 'Annex C') }}</span>
      <div class="spacer" />
      <span class="peer mono" :title="snapshot?.peer">{{ snapshot?.peer }}</span>
      <StatusBadge :label="status" :tone="connected ? 'success' : running ? 'warning' : 'neutral'" />
      <div class="counts mono">
        <span class="tx">TX {{ snapshot?.tx ?? 0 }}</span>
        <span class="rx">RX {{ snapshot?.rx ?? 0 }}</span>
        <span :class="{ danger: snapshot?.errors }">ERR {{ snapshot?.errors ?? 0 }}</span>
      </div>
    </header>
    <div v-if="failure" class="failure row" role="alert">
      <span>{{ failure }}</span>
      <SlButton v-if="!settings" size="sm" @click="load">{{ tr('重试', 'Retry') }}</SlButton>
      <SlButton v-else variant="ghost" size="sm" :aria-label="tr('关闭', 'Dismiss')" @click="failure = ''"><X :size="15" /></SlButton>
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
            <SlButton :title="tr('刷新串口', 'Refresh ports')" :aria-label="tr('刷新串口', 'Refresh ports')" @click="run(loadPorts)"><RefreshCw :size="15" /></SlButton>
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
          <MasterQuery v-if="master" :snapshot="snapshot" :pending="pending" @error="failure = $event" @refresh="refresh" />
          <SlavePoints v-else ref="editor" :points="settings.points" :snapshot="snapshot" @error="failure = $event" @refresh="refresh" />
        </aside>
        <TrafficLog :logs="snapshot.logs || []" :master="master" :running="running" @clear="clear" />
      </div>
    </template>
  </main>
</template>
