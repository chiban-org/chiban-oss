import type { DbOrTx } from '@/db/client'
import { localToUtc } from '@/features/inspections/zonedTime'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { getLocalOptionsAt } from '@/features/localOptions/settings'
import type { Pack } from '@/features/packs/loadPack'
import type {
  ClockRule,
  LocalOptionCondition,
  LocalOptionsDeclaration,
  LocalOptionValues,
} from '@/features/packs/schema'
import { townTimeZone } from '@/features/town/timeZone'
import type { CivilDate } from '@/types/civilDate'

const LAST_MINUTE = 24 * 60 - 1

export function countedUnit(
  length: { value: number; businessDaysWhen: LocalOptionCondition },
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): { unit: 'days' | 'business_days'; value: number } {
  const business = conditionHolds(length.businessDaysWhen, values, decl)
  return { unit: business ? 'business_days' : 'days', value: length.value }
}

export async function optionUnitRule(
  tx: DbOrTx,
  rule: ClockRule,
  start: { pack: Pack; onDate: CivilDate; startAt: Date | null },
  signal: AbortSignal,
): Promise<ClockRule> {
  const length = rule.length
  if (length.unit !== 'days_or_business_days') return rule
  const at = start.startAt ?? localToUtc(start.onDate, LAST_MINUTE, await townTimeZone(tx, signal))
  const { values } = await getLocalOptionsAt(tx, at, signal)
  return { ...rule, length: countedUnit(length, values, start.pack.localOptions) }
}
