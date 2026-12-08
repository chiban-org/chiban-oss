import type { DbOrTx } from '@/db/client'
import { computeRuleDue, settingDefault } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { publishedSettingValue } from '@/features/clocks/typeScopedSetting'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface TownTarget {
  due: CivilDate
  value: number
  unit: 'days' | 'business_days'
}

export function townTargetDue(
  rule: ClockRule,
  value: number,
  startDate: CivilDate,
  calendar: TownCalendar,
): CivilDate | null {
  if (rule.length.unit !== 'none' || rule.length.townTarget === undefined || value <= 0) {
    return null
  }
  const { unit } = rule.length.townTarget
  return computeRuleDue(rule, { unit, value }, startDate, calendar).due
}

export async function townTargetOf(
  tx: DbOrTx,
  rule: ClockRule,
  startDate: CivilDate,
  calendar: TownCalendar,
  signal: AbortSignal,
): Promise<TownTarget | null> {
  if (rule.length.unit !== 'none' || rule.length.townTarget === undefined) return null
  const { setting, unit } = rule.length.townTarget
  const value =
    (await publishedSettingValue(tx, setting, signal)) ??
    settingDefault(ruleByKey(loadPack(), setting))
  const due = townTargetDue(rule, value, startDate, calendar)
  return due === null ? null : { due, value, unit }
}

export async function townTargetFor(
  tx: DbOrTx,
  rule: ClockRule,
  startDate: CivilDate,
  calendar: TownCalendar,
  signal: AbortSignal,
): Promise<CivilDate | null> {
  return (await townTargetOf(tx, rule, startDate, calendar, signal))?.due ?? null
}
