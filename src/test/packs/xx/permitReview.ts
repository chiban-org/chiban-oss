import type { RecurringClockRule } from '@/features/clocks/recurrenceRule'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from './calendar'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

const PERMIT_ACT = 'https://laws.example/vellmora/permit-act'

export const XX_REVIEW_KEY = 'xx.review.annual'
export const XX_REVIEW_NOTICE_KEY = 'xx.review.hearing_notice'

export const REVIEW_RULE: RecurringClockRule = {
  kind: 'clock',
  key: XX_REVIEW_KEY,
  version: 1,
  label: 'Annual permit review',
  citation: { label: 'Vellmora Permit Act 14', url: PERMIT_ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'permit_issued',
  length: { unit: 'months', value: 12 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  recurrence: { every: { unit: 'months', value: 12 } },
  overridePolicy: { policy: 'fixed' },
}

export const REVIEW_NOTICE_RULE: ClockRule = {
  kind: 'clock',
  key: XX_REVIEW_NOTICE_KEY,
  version: 1,
  label: 'Notify the landowner of the review hearing',
  citation: { label: 'Vellmora Permit Act 14', url: PERMIT_ACT },
  clockType: 'notice_lead',
  whose: 'board',
  startEvent: 'review_hearing_scheduled',
  length: { unit: 'days', value: 7 },
  direction: 'before',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  cancelledBy: 'review_hearing_scheduled',
  overridePolicy: { policy: 'fixed' },
}

export const NO_FACTS = { classification: null, dwellingUnits: null, afterTheFact: false } as const

export const XX_CALENDAR = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [])

export function clockRuleOf(pack: StatePack, key: string): ClockRule | undefined {
  const rule = pack.manifest.rules.find((r) => r.key === key)
  return rule?.kind === 'clock' ? rule : undefined
}

const REVIEW_RULES: PackRule[] = [...XX_PACK.manifest.rules, REVIEW_RULE, REVIEW_NOTICE_RULE]

export const XX_PERMIT_REVIEW: StatePack = xxPackWith({
  manifest: {
    rules: REVIEW_RULES,
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.board_variance'
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_REVIEW_KEY, XX_REVIEW_NOTICE_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: REVIEW_RULES }] },
})

export const XX_PERMIT_REVIEW_WITHOUT_NOTICE: StatePack = xxPackWith({
  manifest: {
    rules: REVIEW_RULES,
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.board_variance'
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, XX_REVIEW_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: REVIEW_RULES }] },
})
