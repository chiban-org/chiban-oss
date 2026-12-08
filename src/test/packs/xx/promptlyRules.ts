import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import {
  promptlyFixture,
  RTK_TIME_STATEMENT,
  XX_PROMPTLY_KEY,
  XX_STATED_TIME_FIXTURE_KEY,
} from '@/test/promptlyFixtures'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const RECORDS_ACT = 'https://laws.example/vellmora/records-act'
export const XX_RTK_TARGET_DAYS = 'xx.rtk.target_days'

const TARGET_DAYS: PackRule = {
  kind: 'town_setting',
  key: XX_RTK_TARGET_DAYS,
  version: 1,
  label: 'Days the town aims to answer a records request in',
  citation: { label: 'Vellmora Records Act 4', url: RECORDS_ACT },
  unit: 'days',
  overridePolicy: { policy: 'delegated_choice', range: { min: 1, max: 30 }, default: 10 },
}

export const XX_RTK_PROMPTLY: ClockRule = {
  kind: 'clock',
  key: XX_PROMPTLY_KEY,
  version: 1,
  label: 'Records request answered promptly',
  citation: { label: 'Vellmora Records Act 4', url: RECORDS_ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'received',
  length: { unit: 'none', townTarget: { setting: XX_RTK_TARGET_DAYS, unit: 'business_days' } },
  direction: 'after',
  consequence: {
    kind: 'lifecycle_outcome',
    text: 'The request is treated as denied when the town records that it was not answered promptly.',
  },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

export const XX_STATED_TIME_FIXTURE: ClockRule = {
  kind: 'clock',
  key: XX_STATED_TIME_FIXTURE_KEY,
  version: 1,
  label: 'Time the town stated it needs',
  citation: { label: 'Vellmora Records Act 3', url: RECORDS_ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: RTK_TIME_STATEMENT,
  length: { unit: 'stated_date' },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The request shows as overdue.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const base = XX_PACK.manifest
const RULES = [...base.rules, TARGET_DAYS, XX_RTK_PROMPTLY, XX_STATED_TIME_FIXTURE]

export const XX_PROMPTLY_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    lifecycles: [...(base.lifecycles ?? []), promptlyFixture],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
