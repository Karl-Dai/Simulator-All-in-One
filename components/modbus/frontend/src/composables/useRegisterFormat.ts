import type { project, main, appstate } from '../../wailsjs/go/models'
import { swapBytes16, float32ToU16Pair, ENDIAN_TO_BYTEORDER, is32BitType, endianLabel, dataTypeLabel } from 'shared-frontend'

export {
  ENDIAN_TO_BYTEORDER, BYTEORDER_TO_ENDIAN, ENDIAN_OPTIONS, endianLabel, is32BitType,
  dataTypeLabel, isFloatFormat, formatU16, formatTypedValue, formatFloatPair, type ValueFormat,
} from 'shared-frontend'

export type MutationMode = 'flip' | 'increment' | 'decrement' | 'random'

export type MutationConfig = project.MutationConfig
export type DataSource = project.DataSource
export type DataSourceConfig = project.DataSourceConfig
export type RegisterDef = main.Point
export type PointMutationInfo = appstate.PointMutationInfo

export function isBitArea(registerType: string): boolean {
  return registerType === 'coil' || registerType === 'discrete_input'
}

export function pointWidth(registerType: string, dataType: string): number {
  return !isBitArea(registerType) && is32BitType(dataType) ? 2 : 1
}

export function pointTypeSummary(reg: { RegisterType: string; DataType: string; Endian?: string }): string {
  if (isBitArea(reg.RegisterType)) return 'Bool'
  const base = dataTypeLabel(reg.DataType)
  return is32BitType(reg.DataType) ? `${base} · ${endianLabel(reg.Endian)}` : base
}

export interface DataTypeBounds {
  min: number
  max: number
  integer: boolean
  defaultMin: number
  defaultMax: number
  defaultStep: number
}

const FLOAT32_MAX = 3.4028234663852886e38

export const DATA_TYPE_BOUNDS: Record<string, DataTypeBounds> = {
  bool: { min: 0, max: 1, integer: true, defaultMin: 0, defaultMax: 1, defaultStep: 1 },
  uint16: { min: 0, max: 65535, integer: true, defaultMin: 0, defaultMax: 100, defaultStep: 1 },
  int16: { min: -32768, max: 32767, integer: true, defaultMin: -100, defaultMax: 100, defaultStep: 1 },
  uint32: { min: 0, max: 4294967295, integer: true, defaultMin: 0, defaultMax: 1000, defaultStep: 1 },
  int32: { min: -2147483648, max: 2147483647, integer: true, defaultMin: -1000, defaultMax: 1000, defaultStep: 1 },
  float32: { min: -FLOAT32_MAX, max: FLOAT32_MAX, integer: false, defaultMin: 0, defaultMax: 100, defaultStep: 0.5 },
}

export function boundsForDataType(dataType: string): DataTypeBounds {
  return DATA_TYPE_BOUNDS[dataType] ?? DATA_TYPE_BOUNDS.uint16
}

export function sharedNumericBounds(regs: ReadonlyArray<{ RegisterType: string; DataType: string }>): {
  min: number
  max: number
  integer: boolean
  types: string[]
} | null {
  const numeric = regs.filter(r => !isBitArea(r.RegisterType))
  if (numeric.length === 0) return null
  const types = Array.from(new Set(numeric.map(r => r.DataType)))
  let min = -Infinity
  let max = Infinity
  let integer = false
  for (const dt of types) {
    const b = boundsForDataType(dt)
    if (b.min > min) min = b.min
    if (b.max < max) max = b.max
    if (b.integer) integer = true
  }
  return { min, max, integer, types }
}

export function defaultMutationFor(regs: ReadonlyArray<{ RegisterType: string; DataType: string }>): {
  mode: MutationMode
  periodMs: number
  min: number
  max: number
  step: number
} {
  const shared = sharedNumericBounds(regs)
  if (!shared) {
    return { mode: 'flip', periodMs: 1000, min: 0, max: 1, step: 1 }
  }
  if (shared.types.length === 1) {
    const b = boundsForDataType(shared.types[0])
    return { mode: 'increment', periodMs: 1000, min: b.defaultMin, max: b.defaultMax, step: b.defaultStep }
  }
  const defaultMin = Math.max(0, shared.min)
  const defaultMax = Math.min(100, shared.max)
  return {
    mode: 'increment',
    periodMs: 1000,
    min: defaultMin <= defaultMax ? defaultMin : shared.min,
    max: defaultMin <= defaultMax ? defaultMax : shared.max,
    step: shared.integer ? 1 : 0.5,
  }
}

export interface MutationValidationError {
  key: string
  params?: Record<string, string | number>
}

export function formatBoundNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  if (Math.abs(n) >= 1e12) return n.toExponential(2)
  return String(n)
}

export function validateMutationParams(
  regs: ReadonlyArray<{ RegisterType: string; DataType: string }>,
  mode: MutationMode,
  periodMs: number,
  min: number,
  max: number,
  step: number,
): MutationValidationError | null {
  if (!Number.isFinite(periodMs) || periodMs < 100 || periodMs > 60000) {
    return { key: 'mutation.invalidPeriod' }
  }
  const numeric = regs.filter(r => !isBitArea(r.RegisterType))
  if (numeric.length === 0) return null

  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    return { key: 'mutation.invalidRange' }
  }
  const needsStep = mode === 'increment' || mode === 'decrement'
  if (needsStep && (!Number.isFinite(step) || step <= 0)) {
    return { key: 'mutation.invalidStep' }
  }
  for (const reg of numeric) {
    const b = boundsForDataType(reg.DataType)
    if (min < b.min || max > b.max) {
      return {
        key: 'mutation.outOfTypeRange',
        params: { type: dataTypeLabel(reg.DataType), min: formatBoundNumber(b.min), max: formatBoundNumber(b.max) },
      }
    }
    if (needsStep && b.integer && !Number.isInteger(step)) {
      return {
        key: 'mutation.integerStepRequired',
        params: { type: dataTypeLabel(reg.DataType) },
      }
    }
  }
  return null
}

export function nextAvailableAddress(
  existing: ReadonlyArray<{ Address: number; RegisterType: string; DataType: string }>,
  registerType: string,
  dataType: string,
): number | undefined {
  const width = pointWidth(registerType, dataType)
  const intervals = existing
    .filter(r => r.RegisterType === registerType)
    .map(r => {
      const end = r.Address + pointWidth(r.RegisterType, r.DataType) - 1
      return [r.Address, end] as const
    })
    .sort((a, b) => a[0] - b[0])
  if (intervals.length === 0) return 0
  const afterLast = intervals[intervals.length - 1][1] + 1
  if (afterLast + width - 1 <= 65535) return afterLast
  // Otherwise search for the earliest gap that fits `width`.
  let candidate = 0
  for (const [start, end] of intervals) {
    if (candidate + width - 1 < start) return candidate
    if (end + 1 > candidate) candidate = end + 1
  }
  return candidate + width - 1 <= 65535 ? candidate : undefined
}

/** Encode a typed numeric value back into two u16 words for write_register. */
export function encodeTypedValue(value: number, dataType: string, endian: string): [number, number] {
  if (dataType === 'float32') return float32ToU16Pair(value, ENDIAN_TO_BYTEORDER[endian] || 'ABCD')
  const buf = new ArrayBuffer(4)
  const view = new DataView(buf)
  if (dataType === 'int32') view.setInt32(0, value)
  else view.setUint32(0, value >>> 0)
  const w0 = view.getUint16(0), w1 = view.getUint16(2)
  const order = ENDIAN_TO_BYTEORDER[endian] || 'ABCD'
  switch (order) {
    case 'ABCD': return [w0, w1]
    case 'CDAB': return [w1, w0]
    case 'BADC': return [swapBytes16(w0), swapBytes16(w1)]
    case 'DCBA': return [swapBytes16(w1), swapBytes16(w0)]
  }
}

export function normalizeMutationMode(value: string): MutationMode {
  return value === 'increment' || value === 'decrement' || value === 'random' ? value : 'flip'
}
