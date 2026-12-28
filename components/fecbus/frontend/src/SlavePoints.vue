<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Bell, Check, Cpu, Minus, Plus } from '@lucide/vue'
import SlButton from 'simlab-ui/components/SlButton.vue'
import SlCheckbox from 'simlab-ui/components/SlCheckbox.vue'
import SlDialog from 'simlab-ui/components/SlDialog.vue'
import { statusLabels, events, pointKeys, pointLabels, tr, type Point, type Snapshot } from './bridge'

const props = defineProps<{ points: Point[]; snapshot: Snapshot }>()
const emit = defineEmits<{ error: [string]; refresh: [] }>()
const points = ref(props.points.map(point => ({ ...point })))
const selected = ref(0)
const current = computed(() => points.value[selected.value])
const saved = ref(JSON.stringify(points.value))
const dirty = computed(() => saved.value !== JSON.stringify(points.value))
const signed = computed(() => [1, 2, 3, 4, 10, 11, 12].includes(current.value.paramType))
const eventCode = ref(3)
const notify = ref(false)
const saving = ref(false)
const discard = ref<() => void>()
let afterSave: (() => void) | undefined
watch(() => props.snapshot.connected, connected => { if (!connected) notify.value = false })

function requestClose(confirm: () => void) {
  if (saving.value) afterSave = confirm
  else if (dirty.value) discard.value = confirm
  else confirm()
}
defineExpose({ requestClose })

function add() {
  const newPoint = current.value
    ? { ...current.value, status: 1 }
    : { controller: 1, unit: 1, device: 1, channel: 1, type: 30, status: 1, paramType: 2, value: 250 }
  for (let i = 1; i <= 255; i++) {
    newPoint.device = i
    if (!points.value.some(point => pointKeys.every(key => point[key] === newPoint[key]))) break
    if (i === 255) {
      emit('error', tr('当前单元下的设备编号已用完。', 'All device IDs in this unit are in use.'))
      return
    }
  }
  points.value.push(newPoint)
  selected.value = points.value.length - 1
}

function remove() {
  points.value.splice(selected.value, 1)
  selected.value = Math.min(selected.value, points.value.length - 1)
}

async function submit(event: SubmitEvent) {
  if (saving.value) return
  const trigger = event.submitter?.id === 'trigger'
  const api = window.go.fecbus.App
  saving.value = true
  emit('error', '')
  try {
    if (dirty.value) {
      await api.SetPoints(points.value)
      saved.value = JSON.stringify(points.value)
    }
    if (trigger) {
      points.value = await api.Trigger(selected.value, eventCode.value, notify.value)
      saved.value = JSON.stringify(points.value)
    }
    afterSave?.()
  } catch (error) {
    emit('error', String(error))
  } finally {
    afterSave = undefined
    saving.value = false
    emit('refresh')
  }
}
</script>

<template>
  <form class="editor" @submit.prevent="submit">
    <fieldset class="stack" :disabled="saving">
      <div class="row">
        <h2><Cpu :size="16" />{{ tr('模拟测点', 'Points') }} · {{ points.length }}</h2>
        <div class="spacer" />
        <SlButton size="sm" :disabled="points.length >= 256" :aria-label="tr('添加测点', 'Add point')" :title="tr('添加测点', 'Add point')" @click="add"><Plus :size="15" /></SlButton>
        <SlButton size="sm" :disabled="points.length <= 1" :aria-label="tr('删除测点', 'Remove point')" :title="tr('删除测点', 'Remove point')" @click="remove"><Minus :size="15" /></SlButton>
      </div>
      <template v-if="current">
        <select v-model.number="selected" name="selected" :aria-label="tr('选择测点', 'Select point')">
          <option v-for="(point, i) in points" :key="i" :value="i">#{{ i + 1 }} · {{ pointKeys.map(key => point[key]).join(' / ') }}</option>
        </select>
        <div class="grid four">
          <label v-for="(key, i) in pointKeys" :key="key">{{ pointLabels()[i] }}
            <input v-model.number="current[key]" :name="key" type="number" required min="1" max="255" />
          </label>
        </div>
        <div class="grid">
          <label>{{ tr('设备类型', 'Device type') }}<input v-model.number="current.type" name="type" type="number" required min="1" max="65535" list="types" /></label>
          <datalist id="types">
            <option value="21">{{ tr('感烟探测器', 'Smoke detector') }}</option>
            <option value="30">{{ tr('感温探测器', 'Heat detector') }}</option>
            <option value="40">{{ tr('火焰探测器', 'Flame detector') }}</option>
          </datalist>
          <label>{{ tr('状态字', 'Status word') }}<input v-model.number="current.status" name="status" type="number" required min="0" max="65535" /></label>
          <label>{{ tr('参量类型', 'Parameter type') }}<input v-model.number="current.paramType" name="paramType" type="number" required min="1" max="255" list="parameters" /></label>
          <datalist id="parameters">
            <option value="2">{{ tr('温度', 'Temperature') }} · 0.1 °C</option>
            <option value="3">{{ tr('压力', 'Pressure') }} · 0.1 MPa</option>
            <option value="11">{{ tr('电压', 'Voltage') }} · 0.1 V</option>
            <option value="17">{{ tr('烟参量', 'Smoke') }}</option>
          </datalist>
          <label>{{ tr('原始值', 'Raw value') }}<input v-model.number="current.value" name="value" type="number" required :min="signed ? -32768 : 0" :max="signed ? 32767 : 65535" /></label>
        </div>
        <div class="preview row">
          <span>{{ statusLabels(current.status).join(' · ') || tr('手动', 'Manual') }}</span>
          <code v-if="current.paramType === 2 && Number.isInteger(current.value)">{{ (current.value / 10).toFixed(1) }} °C</code>
        </div>
        <SlButton type="submit" :disabled="!dirty" :variant="dirty ? 'primary' : 'default'">
          <template #icon><Check :size="15" /></template>
          {{ dirty ? tr('应用全部测点', 'Apply all points') : tr('测点已应用', 'Points applied') }}
        </SlButton>
        <h2 class="section"><Bell :size="16" />{{ tr('模拟事件', 'Simulate event') }}</h2>
        <select v-model.number="eventCode" name="event" :aria-label="tr('事件类型', 'Event type')">
          <option v-for="[code, name] in events()" :key="code" :value="code">{{ code }} · {{ name }}</option>
        </select>
        <SlCheckbox v-model="notify" :disabled="!snapshot.connected">{{ tr('同时主动通告主站', 'Also notify master') }}</SlCheckbox>
        <SlButton id="trigger" type="submit" :disabled="notify && (!snapshot.connected || snapshot.busy)" variant="primary">
          {{ dirty ? tr('应用测点并生成事件', 'Apply and trigger event') : tr('生成事件', 'Trigger event') }}
        </SlButton>
        <p class="hint">{{ tr('事件更新所选测点的状态。未通告的事件可由主站查询。', 'Events update this point. The master can query events without an active notification.') }}</p>
      </template>
    </fieldset>
  </form>
  <SlDialog :open="!!discard" role="alertdialog" :title="tr('测点修改尚未应用', 'Unapplied point changes')"
    :close-label="tr('继续编辑', 'Keep editing')" @close="discard = undefined">
    <p>{{ tr('关闭窗口会丢失这些修改。要保留修改，请继续编辑并应用全部测点。',
      'Closing will discard these changes. To keep them, return to the editor and apply all points.') }}</p>
    <template #actions>
      <SlButton @click="discard = undefined">{{ tr('继续编辑', 'Keep editing') }}</SlButton>
      <SlButton variant="danger" @click="discard?.()">{{ tr('放弃修改并关闭', 'Discard and close') }}</SlButton>
    </template>
  </SlDialog>
</template>
