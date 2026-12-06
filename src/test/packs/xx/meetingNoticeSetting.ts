import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_NOTICE_DAYS_KEY = 'xx.bp.notice_days'
export const XX_SCOPED_NOTICE_KEY = 'xx.bp.scoped_notice'
export const XX_NOTICED_MEETING_KEY = 'xx.bp.noticed_meeting'

const POLICY = { policy: 'delegated_choice' as const, range: { min: 1, max: 60 }, default: 10 }

const NOTICE_DAYS: PackRule = {
  kind: 'town_setting',
  key: XX_NOTICE_DAYS_KEY,
  version: 1,
  label: 'Days of notice before a review meeting',
  citation: XX_SR_CITATION,
  unit: 'days',
  overridePolicy: POLICY,
}

const BASE = {
  kind: 'clock' as const,
  version: 1,
  citation: XX_SR_CITATION,
  consequence: { kind: 'none_stated' as const, text: 'The act states no consequence.' },
  extension: { allowed: false as const, note: 'The act provides no extension.' },
  waivable: false,
}

const SCOPED_NOTICE: ClockRule = {
  ...BASE,
  key: XX_SCOPED_NOTICE_KEY,
  label: 'Notice before the review meeting',
  clockType: 'notice_lead',
  whose: 'official',
  startEvent: 'application_received',
  length: { unit: 'days', fromSetting: XX_NOTICE_DAYS_KEY, scope: 'application_type' },
  direction: 'before',
  overridePolicy: POLICY,
}

const NOTICED_MEETING: ClockRule = {
  ...BASE,
  key: XX_NOTICED_MEETING_KEY,
  label: 'Review at the next noticed meeting',
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'application_received',
  length: {
    unit: 'days',
    value: 30,
    earlierOfNextRegularMeeting: { boardKind: 'land_board', noticeRuleKey: XX_SCOPED_NOTICE_KEY },
  },
  direction: 'after',
  overridePolicy: { policy: 'fixed' },
}

const RULES: PackRule[] = [...XX_PACK.manifest.rules, NOTICE_DAYS, SCOPED_NOTICE, NOTICED_MEETING]

export const XX_MEETING_NOTICE_SETTING: StatePack = xxPackWith({
  manifest: { ...XX_PACK.manifest, rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
