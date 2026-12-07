import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_SR_CITATION } from './lifecycleRules'
import { routeOnCase, withRouteLifecycles } from './routeCases'
import { XX_BP_REVIEW_DAYS_KEY, XX_SCOPED_SETTING_RULES } from './scopedSettingRules'
import { xxPackWith } from './variants'

export const XX_BP_APPEAL_WINDOW_KEY = 'xx.bp.appeal_window'
export const XX_BP_NOTICE_LEAD_KEY = 'xx.bp.notice_lead'
export const XX_BP_MEETING_REVIEW_KEY = 'xx.bp.meeting_review'

const SCOPED_DAYS = {
  unit: 'days' as const,
  fromSetting: XX_BP_REVIEW_DAYS_KEY,
  scope: 'application_type' as const,
}
const POLICY = { policy: 'delegated_choice' as const, range: { min: 5, max: 90 }, default: 30 }

const BASE: Omit<ClockRule, 'key' | 'label' | 'clockType' | 'whose' | 'startEvent' | 'length'> = {
  kind: 'clock',
  version: 1,
  citation: XX_SR_CITATION,
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: POLICY,
}

const APPEAL_WINDOW: ClockRule = {
  ...BASE,
  key: XX_BP_APPEAL_WINDOW_KEY,
  label: 'Appeal of a permit decision',
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: 'board_vote',
  length: SCOPED_DAYS,
  consequence: { kind: 'appeal_untimely', text: 'The appeal is late.' },
}

const NOTICE_LEAD: ClockRule = {
  ...BASE,
  key: XX_BP_NOTICE_LEAD_KEY,
  label: 'Notice before the review meeting',
  clockType: 'notice_lead',
  whose: 'official',
  startEvent: 'application_received',
  length: SCOPED_DAYS,
  direction: 'before',
}

const MEETING_REVIEW: ClockRule = {
  ...BASE,
  key: XX_BP_MEETING_REVIEW_KEY,
  label: 'Review at the next regular meeting',
  clockType: 'action_due',
  whose: 'board',
  startEvent: 'application_received',
  length: {
    unit: 'days',
    value: 30,
    earlierOfNextRegularMeeting: { boardKind: 'land_board', noticeRuleKey: XX_BP_NOTICE_LEAD_KEY },
  },
  overridePolicy: { policy: 'fixed' },
}

const RULES: PackRule[] = [
  ...XX_SCOPED_SETTING_RULES.manifest.rules,
  APPEAL_WINDOW,
  NOTICE_LEAD,
  MEETING_REVIEW,
]

export const XX_SCOPED_APPEAL_WINDOW: StatePack = withRouteLifecycles(
  xxPackWith({
    roles: { rules: { adminAppealToBoard: XX_BP_APPEAL_WINDOW_KEY } },
    manifest: { ...XX_SCOPED_SETTING_RULES.manifest, rules: RULES },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: RULES }],
      appealRoutes: [
        routeOnCase({
          key: 'xx.admin_to_board',
          label: XX_SR_CITATION.label,
          from: { node: 'administrative_decision' },
          node: 'board_appeal',
          windowRuleKey: XX_BP_APPEAL_WINDOW_KEY,
          citation: XX_SR_CITATION,
        }),
      ],
    },
  }),
)
