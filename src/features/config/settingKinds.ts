import type { ConfigKind } from '@/features/config/kindNames'
import type { SettingKind } from '@/features/packs/schema/vesting'

export type SettingResolution = 'at_creation' | 'at_submission' | 'at_filing_or_current'

export interface SettingKindRow {
  configKind: ConfigKind
  resolution: SettingResolution
}

export const SETTING_KINDS: Readonly<Record<SettingKind, SettingKindRow>> = {
  application_type: { configKind: 'application_type', resolution: 'at_creation' },
  form: { configKind: 'form', resolution: 'at_creation' },
  fee_schedule: { configKind: 'fee_schedule', resolution: 'at_creation' },
  condition_library: { configKind: 'condition_library', resolution: 'at_creation' },
  inspection_checklist: { configKind: 'inspection_checklist', resolution: 'at_creation' },
  template: { configKind: 'template', resolution: 'at_creation' },
  local_options: { configKind: 'local_options', resolution: 'at_submission' },
  clock_setting: { configKind: 'town_rule_setting', resolution: 'at_filing_or_current' },
}

export const EFFECTIVE_ON_FIELD = 'effectiveOn'

const EFFECTIVE_DATED_KINDS: readonly ConfigKind[] = [
  'fee_schedule',
  'town_rule_setting',
  'inspection_checklist',
  'template',
]

export function takesEffectiveDate(kind: ConfigKind): boolean {
  return EFFECTIVE_DATED_KINDS.includes(kind)
}
