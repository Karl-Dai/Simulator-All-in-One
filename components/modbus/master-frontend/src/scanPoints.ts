import { dataTypeLabel, endianLabel, formatFloatPair, formatTypedValue, formatU16, is32BitType, isFloatFormat, type ValueFormat } from 'shared-frontend'
import type { RegisterValueDto, ScanPoint } from './types'

export function scanRows(values: RegisterValueDto[], points: ScanPoint[], format: ValueFormat, bitArea: boolean, start: number) {
  const definitions = new Map(points.map(point => [point.Address, point]))
  const rows = []
  for (let i = 0; i < values.length; i++) {
    const word = values[i]!
    const point = definitions.get(word.Address)
    const type = point?.DataType ?? (bitArea ? 'bool' : 'uint16')
    const wide = !bitArea && (format === 'auto' ? is32BitType(type) : isFloatFormat(format))
    const isStart = format === 'auto' || (word.Address - start) % 2 === 0
    const next = values[i + 1]
    const pair = wide && isStart && next?.Address === word.Address + 1 ? next : undefined
    const registers = pair ? [word, pair] : [word]
    const raw = word.RawValue
    let value: string
    if (wide && !pair) value = '—'
    else if (format === 'auto' || bitArea) value = formatTypedValue({ DataType: type, Endian: point?.Endian }, raw, pair?.RawValue ?? 0)
    else if (pair) value = formatFloatPair(format, raw, pair.RawValue)
    else value = formatU16(raw, format)
    rows.push({
      address: word.Address, registers, value, alias: point?.Name ?? '',
      type: is32BitType(type) ? `${dataTypeLabel(type)} · ${endianLabel(point?.Endian)}` : dataTypeLabel(type),
      raw: wide ? registers.map(r => formatU16(r.RawValue, 'hex')).join(' ') : String(raw),
    })
    if (pair) i++
  }
  return rows
}
