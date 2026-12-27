<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { Repeat, Send, ScanSearch } from '@lucide/vue'
import SlButton from 'simlab-ui/components/SlButton.vue'
import SlSwitch from 'simlab-ui/components/SlSwitch.vue'
import { tr, hex, pointKeys, pointLabels, type Snapshot } from './bridge'

const props = defineProps<{ snapshot: Snapshot; pending: boolean }>()
const emit = defineEmits<{ error: [string]; refresh: [] }>()
const functions = computed(() => [
  [0x21, tr('设备巡检', 'Poll device')], [0x22, tr('设备状态', 'Device status')],
  [0x23, tr('设备配置', 'Configuration')], [0x24, tr('设备标识', 'Identifier')],
  [0x25, tr('设备参量', 'Parameter')], [0x29, tr('当前事件', 'Current events')],
  [0x2A, tr('历史事件', 'Event history')], [0x2B, tr('停止查询事件', 'Stop event query')],
  [0x2C, tr('协议版本', 'Protocol version')]
] as const)
const fn = ref(0x22)
const depth = ref(0)
const eventCode = ref(0)
const today = new Date()
const since = ref([today.getFullYear(), today.getMonth() + 1, today.getDate()].map(x => String(x).padStart(2, '0')).join('-'))
const target = reactive({ controller: 1, unit: 1, device: 1, channel: 1 })
const filter = ref(0)
const scoped = computed(() => [0x22, 0x23, 0x24].includes(fn.value))
const event = computed(() => [0x29, 0x2A, 0x2B].includes(fn.value))
const fields = computed(() => pointKeys.slice(0, scoped.value ? depth.value : fn.value === 0x25 ? 4 : 0))

const request = computed(() => {
  const data = [fn.value, ...fields.value.map(key => target[key])]
  if (event.value) data.push(filter.value)
  if (fn.value === 0x29 || fn.value === 0x2A) data.push(eventCode.value & 255, eventCode.value >> 8)
  if (fn.value === 0x2A) {
    const [year, month, day] = since.value.split('-').map(Number)
    data.push(year - 2000, month, day)
  }
  return data
})

const interval = ref(2000)
const polling = ref(false)
const sending = ref(false)
const blocked = computed(() => props.pending || sending.value || !props.snapshot.connected || (props.snapshot.busy && fn.value !== 0x2B))
const form = ref<HTMLFormElement>()
let timer: ReturnType<typeof setInterval>

async function send() {
  if (blocked.value) return
  sending.value = true
  emit('error', '')
  try {
    await window.go.fecbus.App.Query(request.value)
    emit('refresh')
  } catch (error) {
    polling.value = false
    emit('error', String(error))
  } finally {
    sending.value = false
  }
}

function toggle(checked: boolean) {
  if (checked && !form.value?.reportValidity()) return
  polling.value = checked
}

watch(polling, active => {
  clearInterval(timer)
  if (active) {
    void send()
    timer = setInterval(send, interval.value)
  }
})
watch(() => props.snapshot.connected, connected => {
  if (!connected) polling.value = false
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <form ref="form" class="editor" @submit.prevent="send">
    <h2><ScanSearch :size="16" />{{ tr('主站查询', 'Master query') }}</h2>
    <fieldset class="stack" :disabled="polling || sending">
      <label>{{ tr('功能码', 'Function code') }}
        <select name="function" v-model.number="fn">
          <option v-for="[code, title] in functions" :key="code" :value="code">0x{{ hex(code) }} · {{ title }}</option>
        </select>
      </label>
      <label v-if="scoped">{{ tr('查询层级', 'Scope') }}
        <select name="depth" v-model.number="depth">
          <option v-for="(title, index) in [tr('从站', 'Slave'), ...pointLabels().slice(0, 3)]" :key="index" :value="index">{{ title }}</option>
        </select>
      </label>
      <div v-if="fields.length" class="grid">
        <label v-for="(key, i) in fields" :key="key">{{ pointLabels()[i] }}
          <input v-model.number="target[key]" :name="key" type="number" required min="1" max="255" />
        </label>
      </div>
      <template v-if="event">
        <label>{{ tr('控制器编号（0 为全部）', 'Controller ID (0 for all)') }}
          <input v-model.number="filter" name="filter" type="number" required min="0" max="255" />
        </label>
        <label v-if="fn !== 0x2B">{{ tr('事件代码（0 为全部）', 'Event code (0 for all)') }}
          <input v-model.number="eventCode" name="eventCode" type="number" required min="0" max="65535" />
        </label>
        <label v-if="fn === 0x2A">{{ tr('起始日期', 'Start date') }}
          <input v-model="since" name="since" type="date" required min="2000-01-01" max="2099-12-31" />
        </label>
      </template>
    </fieldset>
    <div class="preview row">
      <span>{{ tr('数据域', 'Data') }}</span>
      <code>{{ request.map(n => Number.isInteger(n) && n >= 0 && n <= 255 ? hex(n) : '--').join(' ') }}</code>
    </div>
    <SlButton type="submit" variant="primary" :disabled="blocked || polling" :loading="sending">
      <template #icon><Send :size="14" /></template>
      {{ tr('发送查询', 'Send query') }}
    </SlButton>
    <template v-if="fn !== 0x2B">
      <div class="section row">
        <h2><Repeat :size="16" />{{ tr('定时轮询', 'Periodic query') }}</h2>
        <SlSwitch :model-value="polling" :disabled="!polling && (!snapshot.connected || pending)" @update:model-value="toggle">{{ polling ? tr('开启', 'On') : tr('关闭', 'Off') }}</SlSwitch>
      </div>
      <label>{{ tr('间隔（毫秒）', 'Interval (ms)') }}
        <input v-model.number="interval" name="interval" type="number" required min="500" max="60000" :disabled="polling" />
      </label>
      <p class="hint">{{ tr('轮询当前功能，等待应答时跳过本次查询。', 'Repeats the selected query and skips cycles while waiting for a reply.') }}</p>
    </template>
  </form>
</template>
