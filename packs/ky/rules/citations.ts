import type { CitationRule, ClockRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_65_8808 = krs(KY_STATUTE_IDS.krs658808)
const KRS_65_8825 = krs(KY_STATUTE_IDS.krs658825)
const KRS_65_8828 = krs(KY_STATUTE_IDS.krs658828)
const KRS_65_8831 = krs(KY_STATUTE_IDS.krs658831)

const RESPONSE_KEY = 'ky.ceb.response'
const HEARING_NOTICE_KEY = 'ky.ceb.hearing_notice'
const APPEAL_KEY = 'ky.ceb.appeal'
const BOARD_ON = { option: 'code_enforcement_board', is: true } as const

const fixedClock = {
  kind: 'clock',
  version: 1,
  length: { unit: 'days', value: 7 },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
} as const

export const KY_CITATION_CLOCKS: ClockRule[] = [
  {
    ...fixedClock,
    key: RESPONSE_KEY,
    label: 'Time to pay a citation or ask for a hearing',
    citation: { label: 'KRS 65.8825(6)', url: KRS_65_8825 },
    clockType: 'action_due',
    whose: 'third_party',
    startEvent: 'citation_issued',
    satisfiedBy: ['citation_responded'],
    length: {
      unit: 'days_or_business_days',
      value: 7,
      businessDaysWhen: { option: 'citation_response_business_days', is: true },
    },
    direction: 'after',
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'If the person neither pays nor asks in writing for a hearing within seven days, the citation becomes a final order and the right to appeal to District Court is waived.',
    },
    extension: { allowed: false, note: 'KRS 65.8825(6) sets seven days.' },
  },
  {
    ...fixedClock,
    key: HEARING_NOTICE_KEY,
    label: 'Notice of a code enforcement board hearing',
    citation: { label: 'KRS 65.8828(1)', url: KRS_65_8828 },
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'citation_hearing_scheduled',
    direction: 'before',
    consequence: {
      kind: 'notice_defective',
      text: 'The board must notify the person of the hearing date, time and place at least seven days before.',
    },
    extension: { allowed: false, note: 'KRS 65.8828(1) sets seven days.' },
  },
  {
    ...fixedClock,
    key: APPEAL_KEY,
    label: 'Appeal of a code enforcement board order to District Court',
    citation: { label: 'KRS 65.8831(1), (3)', url: KRS_65_8831 },
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'final_order_entered',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: {
      kind: 'appeal_untimely',
      text: 'An appeal to District Court must be filed within 30 days of the date the order is issued. Unappealed, the order is final for all purposes.',
    },
    extension: { allowed: false, note: 'KRS 65.8831(1) sets thirty days.' },
    closureRelief: false,
  },
]

export const KY_CITATION_RULE: CitationRule = {
  kind: 'citation',
  key: 'ky.ceb.citation',
  version: 1,
  label: 'Code enforcement board citation',
  citation: { label: 'KRS 65.8825', url: KRS_65_8825 },
  offers: [
    {
      key: 'ordinance',
      label: 'Local ordinances other than zoning',
      provisionKinds: ['other_local_ordinance'],
      when: [BOARD_ON],
    },
    {
      key: 'zoning',
      label: 'Zoning ordinance, permit conditions, approved plans and board decisions',
      provisionKinds: ['zoning_ordinance', 'permit_condition', 'approved_plan', 'board_decision'],
      when: [BOARD_ON, { option: 'ceb_hears_zoning', is: true }],
    },
  ],
  responseRuleKey: RESPONSE_KEY,
  hearingNoticeRuleKey: HEARING_NOTICE_KEY,
  appealRuleKey: APPEAL_KEY,
  serviceMethods: ['personal', 'adult_on_premises', 'first_class_mail', 'posting'],
  civilOffenseCitation: { label: 'KRS 65.8808(2)', url: KRS_65_8808 },
  texts: {
    waiver:
      'If you do not pay the fine or ask in writing for a hearing within the time allowed, you waive the right to a hearing, the finding that the violation was committed becomes final, and you waive the right to appeal the final order to District Court (KRS 65.8825(4)(j)).',
    defaultOrder:
      'Because no payment or written request for a hearing was received in time, or the person did not appear at the hearing, the citation as issued is a final order imposing the fine it states, and the right to appeal to District Court is waived (KRS 65.8825(6), 65.8828(1)).',
    appealRights:
      'You may appeal this order to the District Court of the county within 30 days of the date it was issued by filing a complaint and a copy of this order (KRS 65.8831(1)).',
  },
  overridePolicy: { policy: 'fixed' },
}

export const KY_CITATION_RULES = [...KY_CITATION_CLOCKS, KY_CITATION_RULE]
