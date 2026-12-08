import { townTargetDue } from '@/features/clocks/townTarget'
import { packTownCalendar } from '@/features/packs/holidays'
import type { ClockRule, PackRule } from '@/features/packs/schema'
import { townTargetIssues } from '@/features/packs/schema/townTargetIssues'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

const CITATION = {
  label: 'Vellmora Records Act 2',
  url: 'https://laws.example/vellmora/records-act',
}

const TARGET_DAYS: PackRule = {
  kind: 'town_setting',
  key: 'xx.rtk.target_days',
  version: 1,
  label: 'Days the town aims to answer a records request in',
  citation: CITATION,
  unit: 'days',
  overridePolicy: { policy: 'delegated_choice', range: { min: 1, max: 30 }, default: 10 },
}

const PROMPTLY: ClockRule = {
  kind: 'clock',
  key: 'xx.rtk.promptly',
  version: 1,
  label: 'Promptly answered records request',
  citation: CITATION,
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'none', townTarget: { setting: TARGET_DAYS.key, unit: 'business_days' } },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The request shows as open.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

function withTargetUnit(rule: ClockRule, unit: 'days' | 'business_days'): ClockRule {
  return rule.length.unit === 'none' && rule.length.townTarget !== undefined
    ? { ...rule, length: { unit: 'none', townTarget: { ...rule.length.townTarget, unit } } }
    : rule
}

function withTargetSetting(rule: ClockRule, setting: string): ClockRule {
  return rule.length.unit === 'none'
    ? { ...rule, length: { unit: 'none', townTarget: { setting, unit: 'business_days' } } }
    : rule
}

export function noDueClockProbes(): Record<string, FieldProbe> {
  return {
    'clock.length.townTarget.setting': probe<ClockRule>({
      base: () => PROMPTLY,
      mutate: (r) => withTargetSetting(r, 'xx.rtk.undeclared'),
      observe: (r) => townTargetIssues([TARGET_DAYS, r]),
    }),
    'clock.length.townTarget.unit': probe<ClockRule>({
      base: () => PROMPTLY,
      mutate: (r) => withTargetUnit(r, 'days'),
      observe: (r) => townTargetDue(r, 10, '2027-01-05' as CivilDate, packTownCalendar()),
    }),
  }
}
