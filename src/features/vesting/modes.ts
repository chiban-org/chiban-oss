import type { ConfigVersionRow } from '@/features/config/store'
import type { FeeLineResult } from '@/features/fees/computeFees'
import type { SettingKind, VestingKind, VestingMode } from '@/features/packs/schema/vesting'
import { addDays, addMonthsClamped, type CivilDate } from '@/types/civilDate'

export type VersionChoice =
  | { use: ConfigVersionRow }
  | { lowerOf: [ConfigVersionRow, ConfigVersionRow] }
  | { split: { vested: ConfigVersionRow; current: ConfigVersionRow } }

const AS_OF: VestingMode = { mode: 'as_of' }

export function modeOf(kind: VestingKind | null, setting: SettingKind): VestingMode {
  return new Map(Object.entries(kind?.modes ?? {})).get(setting) ?? AS_OF
}

export function inForceFrom(version: ConfigVersionRow): CivilDate {
  const published = version.publishedAt ?? version.createdAt
  return (version.effectiveOn ?? published.toISOString().slice(0, 10)) as CivilDate
}

function windowEnd(from: CivilDate, length: { unit: 'days' | 'months'; value: number }): CivilDate {
  return length.unit === 'months'
    ? addMonthsClamped(from, length.value)
    : addDays(from, length.value)
}

export function versionsFor(
  mode: VestingMode,
  vested: ConfigVersionRow,
  current: ConfigVersionRow,
  at: CivilDate,
): VersionChoice {
  switch (mode.mode) {
    case 'as_of':
      return { use: vested }
    case 'window':
      return at <= windowEnd(inForceFrom(vested), mode.length) ? { use: vested } : { use: current }
    case 'lower_of':
      return { lowerOf: [vested, current] }
    case 'vested_quantity':
      return { split: { vested, current } }
  }
}

function lowerLine(vested: FeeLineResult, current: FeeLineResult): FeeLineResult {
  if (!('value' in vested.amount)) return vested
  if (!('value' in current.amount)) return current
  return current.amount.value < vested.amount.value ? current : vested
}

export function lowerOfLines(vested: FeeLineResult[], current: FeeLineResult[]): FeeLineResult[] {
  const currentByCode = new Map(current.map((l) => [l.code, l]))
  const vestedCodes = new Set(vested.map((l) => l.code))
  return [
    ...vested.map((l) => {
      const other = currentByCode.get(l.code)
      return other === undefined ? l : lowerLine(l, other)
    }),
    ...current.filter((l) => !vestedCodes.has(l.code)),
  ]
}

export function splitPerUnit(input: {
  units: number
  vestedUnits: number
  vestedCents: number
  currentCents: number
}): number {
  const vestedUnits = Math.max(0, input.vestedUnits)
  const atVested = Math.min(input.units, vestedUnits)
  const atCurrent = Math.max(0, input.units - vestedUnits)
  return Math.round(atVested * input.vestedCents + atCurrent * input.currentCents)
}

function settingValue(version: ConfigVersionRow): number | null {
  const value = (version.body as { value?: unknown } | null)?.value
  return typeof value === 'number' ? value : null
}

export function lowerSetting(
  vested: ConfigVersionRow,
  current: ConfigVersionRow,
): ConfigVersionRow {
  const a = settingValue(vested)
  const b = settingValue(current)
  return a !== null && b !== null && b < a ? current : vested
}
