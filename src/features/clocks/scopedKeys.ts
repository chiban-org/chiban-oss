import { TownRuleSettingBodySchema } from '@/features/config/kinds'
import type { Pack } from '@/features/packs/loadPack'

function noticeRulesOf(pack: Pack, ruleKeys: readonly string[]): string[] {
  const bound = new Set(ruleKeys)
  return pack.rules.flatMap((rule) =>
    rule.kind === 'clock' && bound.has(rule.key) && 'earlierOfNextRegularMeeting' in rule.length
      ? [rule.length.earlierOfNextRegularMeeting.noticeRuleKey]
      : [],
  )
}

function settingKeysOf(pack: Pack, ruleKeys: readonly string[], scopedOnly: boolean): string[] {
  const bound = new Set([...ruleKeys, ...noticeRulesOf(pack, ruleKeys)])
  const keys = pack.rules.flatMap((rule) =>
    rule.kind === 'clock' &&
    bound.has(rule.key) &&
    'fromSetting' in rule.length &&
    (!scopedOnly || rule.length.scope === 'application_type')
      ? [rule.length.fromSetting]
      : [],
  )
  return [...new Set(keys)]
}

export function scopedSettingKeys(pack: Pack, ruleKeys: readonly string[]): string[] {
  return settingKeysOf(pack, ruleKeys, true)
}

export function boundSettingKeys(pack: Pack, ruleKeys: readonly string[]): string[] {
  return settingKeysOf(pack, ruleKeys, false)
}

export function townValueFromBody(
  body: unknown,
  scope: 'application_type' | undefined,
  applicationTypeKey: string,
): number | undefined {
  const parsed = TownRuleSettingBodySchema.safeParse(body)
  if (!parsed.success) return undefined
  const byType = scope === undefined ? {} : (parsed.data.byApplicationType ?? {})
  return Object.hasOwn(byType, applicationTypeKey) ? byType[applicationTypeKey] : parsed.data.value
}
