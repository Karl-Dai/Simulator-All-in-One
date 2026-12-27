<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Activity, RadioTower, Trash2 } from '@lucide/vue'
import SlButton from 'simlab-ui/components/SlButton.vue'
import SlCheckbox from 'simlab-ui/components/SlCheckbox.vue'
import { statusLabels, events, tr, type Log } from './bridge'

const props = defineProps<{ logs: Log[]; master: boolean; running: boolean }>()
defineEmits<{ clear: [] }>()
const viewport = ref<HTMLElement>()
const direction = ref('')
const follow = ref(true)
const rows = computed(() => props.logs.filter(row => !direction.value || row.dir === direction.value))
function describe(row: Log) {
  if (row.status == null) return ''
  const name = events().find(([code]) => code === row.eventCode)?.[1]
  const flags = statusLabels(row.status).join(' · ') || tr('手动', 'Manual')
  return name ? name + ' · ' + flags : flags
}
const last = computed(() => rows.value.at(-1)?.id)
watch([last, follow, direction], () => {
  if (follow.value && viewport.value) viewport.value.scrollTop = viewport.value.scrollHeight
}, { flush: 'post' })
</script>

<template>
  <section class="traffic">
    <div class="tools row">
      <h2><Activity :size="16" />{{ tr('通信记录', 'Traffic') }}</h2>
      <div class="spacer" />
      <select v-model="direction" :aria-label="tr('筛选记录', 'Filter traffic')">
        <option value="">{{ tr('全部', 'All') }}</option>
        <option v-for="dir in ['TX', 'RX', 'INFO', 'ERR']" :key="dir" :value="dir">{{ dir }}</option>
      </select>
      <SlCheckbox v-model="follow">{{ tr('自动滚动', 'Follow') }}</SlCheckbox>
      <SlButton variant="ghost" size="sm" :disabled="!logs.length" :aria-label="tr('清空记录', 'Clear log')" :title="tr('清空记录', 'Clear log')" @click="$emit('clear')"><Trash2 :size="15" /></SlButton>
    </div>
    <div ref="viewport" class="viewport">
      <table v-if="rows.length">
        <thead>
          <tr><th>{{ tr('时间', 'Time') }}</th><th>{{ tr('方向', 'Dir') }}</th><th>{{ tr('解析 / 十六进制报文', 'Summary / Hex frame') }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id" :class="{ error: row.dir === 'ERR' }">
            <td class="mono">{{ row.time }}</td>
            <td class="mono" :class="row.dir.toLowerCase()">{{ row.dir }}</td>
            <td><strong v-if="row.status != null">{{ describe(row) }} · </strong>{{ row.summary }}<code v-if="row.hex">{{ row.hex }}</code></td>
          </tr>
        </tbody>
      </table>
      <div v-else class="empty">
        <RadioTower :size="32" :stroke-width="1.5" />
        <strong>{{ direction ? tr('没有匹配的记录', 'No matching records') : tr('等待通信报文', 'Waiting for traffic') }}</strong>
        <p v-if="!direction && !running && master">{{ tr('连接后自动查询协议版本与当前事件。', 'Connecting requests the protocol version and current events.') }}</p>
        <p v-else-if="!direction && !running">{{ tr('启动后，从站会根据已应用的测点自动应答。', 'Start to answer queries using the applied points.') }}</p>
      </div>
    </div>
  </section>
</template>
