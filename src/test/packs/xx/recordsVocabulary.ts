import type { ClockRule, CountingPolicy, StatePack } from '@/features/packs/schema'
import { XX_COUNTING } from './calendar'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const RECORDS_ACT = 'https://laws.example/vellmora/records-act'
const RECORDS_ACT_2 = 'Vellmora Records Act 2'
export const XX_RECORDS_CALENDAR = 'xx.records_calendar'

export const XX_RECORDS_CALENDAR_POLICY: CountingPolicy = {
  ...XX_COUNTING,
  shortPeriod: { underDays: null, citation: RECORDS_ACT_2 },
  rollForward: { scope: 'every_after_period', citation: RECORDS_ACT_2 },
}

export const XX_RTK_RESPONSE_DAYS: ClockRule = {
  kind: 'clock',
  key: 'xx.rtk.response_days',
  version: 1,
  label: 'Records request answered in days',
  citation: { label: RECORDS_ACT_2, url: RECORDS_ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'days', value: 5 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The request shows as overdue.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  countingProfile: XX_RECORDS_CALENDAR,
}

export function recordsVocabularyWith(rules: readonly ClockRule[]): StatePack {
  const base = XX_PACK.manifest
  const keys = new Set(rules.map((r) => r.key))
  const all = [...base.rules.filter((r) => !keys.has(r.key)), ...rules]
  return xxPackWith({
    manifest: { rules: all },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: all }],
      countingProfiles: { [XX_RECORDS_CALENDAR]: XX_RECORDS_CALENDAR_POLICY },
    },
  })
}

export const XX_RECORDS_VOCABULARY: StatePack = recordsVocabularyWith([XX_RTK_RESPONSE_DAYS])
