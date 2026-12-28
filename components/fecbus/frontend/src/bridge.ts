import { ref } from 'vue'
import type { AppearanceV1, ResolvedLocale } from 'simlab-ui/contracts/appearance'

export interface Config {
  transport: 'serial' | 'tcp'
  host: string
  port: number
  serial: string
  baud: number
  address: number
}

export interface Point {
  controller: number
  unit: number
  device: number
  channel: number
  type: number
  status: number
  paramType: number
  value: number
}

export interface Settings {
  role: 'master' | 'slave'
  config: Config
  points: Point[]
}

export interface Log {
  id: number
  time: string
  dir: 'TX' | 'RX' | 'INFO' | 'ERR'
  hex: string
  summary: string
  eventCode?: number
  status?: number
}

export interface Snapshot {
  running: boolean
  connected: boolean
  busy: boolean
  peer: string
  tx: number
  rx: number
  errors: number
  logs: Log[]
}

export interface AppBridge {
  Settings(): Promise<Settings>
  Ports(): Promise<string[]>
  Start(config: Config): Promise<void>
  Stop(): Promise<void>
  Snapshot(): Promise<Snapshot>
  SetPoints(points: Point[]): Promise<void>
  Query(data: number[]): Promise<void>
  Trigger(index: number, code: number, notify: boolean): Promise<Point[]>
  ClearLog(): Promise<void>
  EnableConfigurationClose(): Promise<void>
  ConfirmConfigurationClose(): Promise<void>
}

declare global {
  interface Window {
    runtime: { EventsOn(event: string, callback: () => void): () => void }
    go: {
      fecbus: { App: AppBridge }
      suitehost: { Appearance: { ReadAppearance(): Promise<AppearanceV1> } }
    }
  }
}

export const locale = ref<ResolvedLocale>('zh-CN')
export const tr = (zh: string, en: string) => locale.value === 'en' ? en : zh
export const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0')
export const pointKeys = ['controller', 'unit', 'device', 'channel'] as const
export const pointLabels = () => [
  tr('控制器', 'Controller'), tr('单元', 'Unit'), tr('设备', 'Device'), tr('通道', 'Channel')
]

export const events = () => [
  [3, tr('火警', 'Fire alarm')], [10, tr('火警撤销', 'Fire cleared')],
  [80, tr('故障', 'Fault')], [100, tr('故障恢复', 'Fault cleared')],
  [72, tr('屏蔽', 'Disable')], [73, tr('屏蔽解除', 'Enable')]
] as const
export const statusLabels = (word: number) => [
  tr('自动', 'Auto'), tr('备电', 'Backup power'), tr('电源故障', 'Power fault'),
  tr('报警', 'Alarm'), tr('启动', 'Started'), tr('反馈', 'Feedback'),
  tr('监管', 'Supervision'), tr('故障', 'Fault'), tr('屏蔽', 'Disabled'),
  tr('气体喷洒', 'Discharge'), tr('应急', 'Emergency')
].filter((_, i) => word & (1 << i))
