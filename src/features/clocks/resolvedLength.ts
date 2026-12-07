import type { DbOrTx } from '@/db/client'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import { publishedSettingValue, settingValueForCase } from '@/features/clocks/typeScopedSetting'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface LengthOf {
  unit: 'days' | 'months' | 'business_days'
  value: number
}

export async function townSettingValue(
  tx: DbOrTx,
  settingKey: string,
  signal: AbortSignal,
): Promise<number | undefined> {
  return await publishedSettingValue(tx, settingKey, signal)
}

const NO_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

export async function resolvedLength(
  tx: DbOrTx,
  rule: ClockRule,
  signal: AbortSignal,
  applicationId?: string,
  at?: CivilDate,
): Promise<LengthOf> {
  const length = rule.length
  const settingKey = 'fromSetting' in length ? length.fromSetting : null
  const setting = settingKey === null ? null : ruleByKey(loadPack(), settingKey)
  const scoped = 'scope' in length && length.scope !== undefined
  const town =
    settingKey === null
      ? undefined
      : await settingValueForCase(tx, { settingKey, scoped, applicationId, at }, signal)
  const { unit, value } = resolveRuleLength(rule, NO_FACTS, setting, town)
  return { unit, value }
}

export function hasWindowLength(rule: ClockRule): boolean {
  return 'fromSetting' in rule.length || 'value' in rule.length
}
