import type { DbOrTx } from '@/db/client'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import { townValueFromBody } from '@/features/clocks/scopedKeys'
import { publishedSettingValue } from '@/features/clocks/typeScopedSetting'
import { resolveClockSetting } from '@/features/config/resolveSetting'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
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

interface CaseSetting {
  applicationId: string
  key: string
  scoped: boolean
  at: CivilDate | undefined
}

async function caseSettingValue(
  tx: DbOrTx,
  setting: CaseSetting,
  signal: AbortSignal,
): Promise<number | undefined> {
  const resolved = await resolveClockSetting(
    tx,
    { kind: 'application', id: setting.applicationId },
    setting,
    setting.at ?? (await townToday(tx, new Date(), signal)),
    signal,
  )
  if (resolved === null) return await publishedSettingValue(tx, setting.key, signal)
  return townValueFromBody(
    resolved.version?.body,
    setting.scoped ? 'application_type' : undefined,
    resolved.applicationTypeKey,
  )
}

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
  let town: number | undefined
  if (settingKey !== null) {
    town =
      applicationId === undefined
        ? await publishedSettingValue(tx, settingKey, signal)
        : await caseSettingValue(tx, { applicationId, key: settingKey, scoped, at }, signal)
  }
  const { unit, value } = resolveRuleLength(rule, NO_FACTS, setting, town)
  return { unit, value }
}

export function hasWindowLength(rule: ClockRule): boolean {
  return 'fromSetting' in rule.length || 'value' in rule.length
}
