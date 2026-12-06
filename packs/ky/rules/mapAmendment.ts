import type { ClockRule, FactCondition } from '@/features/packs/schema'
import { KY_MA_EVENTS } from '../events'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_100_211 = krs(KY_STATUTE_IDS.krs100211)
const KRS_100_2111 = krs(KY_STATUTE_IDS.krs1002111)

const REGIME_211: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_211',
}
const REGIME_2111: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_2111',
}

const commissionDays = (days: string): FactCondition => ({
  fact: 'localOption',
  option: 'commission_recommendation_days',
  is: days,
})

function clock(
  shape: Pick<ClockRule, 'key' | 'label' | 'citation' | 'startEvent' | 'consequence'> &
    Partial<ClockRule> & { days: number },
): ClockRule {
  const { days, ...rest } = shape
  return {
    kind: 'clock',
    version: 1,
    clockType: 'action_due',
    whose: 'board',
    length: { unit: 'days', value: days },
    direction: 'after',
    extension: { allowed: false, note: 'KRS Chapter 100 provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    ...rest,
  }
}

export const KY_MA_CLOCKS: ClockRule[] = [
  clock({
    key: 'ky.ma.commission',
    label: 'Planning commission recommendation deadline',
    citation: { label: 'KRS 100.211(2)(c), (e)', url: KRS_100_211 },
    startEvent: 'application_completed',
    days: 60,
    length: {
      unit: 'days',
      cases: [
        { when: commissionDays('90'), value: 90 },
        { when: commissionDays('120'), value: 120 },
      ],
      otherwise: 60,
    },
    consequence: {
      kind: 'none_stated',
      text: 'If the planning commission does not recommend in time and the applicant has not waived the time in writing, the application goes to the legislative body without a recommendation. Chiban does not apply this deadline under KRS 100.2111, because that statute does not say whether it applies.',
    },
    extension: {
      allowed: false,
      note: 'KRS 100.211(2)(e) provides no extension; the applicant may waive the time in writing.',
    },
    waivable: true,
    waiverConsent: 'applicant_written',
    allowedAdjustments: ['waiver'],
    satisfiedBy: [KY_MA_EVENTS.recommendationVoted, KY_MA_EVENTS.tieVote],
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'ky.ma.tie',
    label: 'Planning commission tie deadline',
    citation: { label: 'KRS 100.211(2)(g)', url: KRS_100_211 },
    startEvent: KY_MA_EVENTS.tieVote,
    days: 30,
    consequence: {
      kind: 'none_stated',
      text: 'If the planning commission does not break the tie within 30 days, the application goes to the legislative body without a recommendation.',
    },
    allowedAdjustments: [],
    satisfiedBy: [KY_MA_EVENTS.recommendationVoted],
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'ky.ma.legislative',
    label: 'Legislative body action deadline',
    citation: { label: 'KRS 100.211(2)(h), (i), (8), 100.347(5)', url: KRS_100_211 },
    startEvent: KY_MA_EVENTS.recommendationMade,
    satisfiedBy: ['final_action_taken'],
    days: 90,
    letterText: { open: 'The legislative body must take final action by {due}.' },
    consequence: {
      kind: 'lifecycle_outcome',
      text: "If the legislative body does not act within 90 days, the planning commission's recommendation becomes final action by operation of law. The deemed final action date is the 90th day itself, even when the last day to act moves to the next business day (Thomas v. Cynthiana-Harrison County-Berry Joint Planning Commission, Ky. App. 2008, unpublished).",
    },
    extension: {
      allowed: false,
      note: 'Mandatory: Evangelical Lutheran Good Samaritan Society v. Albert Oil Co., 969 S.W.2d 691 (Ky. 1998).',
    },
    allowedAdjustments: [],
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'ky.ma.review_window',
    label: 'Time to ask the legislative body to review the recommendation',
    citation: { label: 'KRS 100.2111(4), 100.347(5)', url: KRS_100_2111 },
    startEvent: KY_MA_EVENTS.recommendationMade,
    satisfiedBy: [KY_MA_EVENTS.reviewRequested],
    days: 21,
    whose: 'third_party',
    letterText: {
      open: 'The recommendation becomes final unless review by the legislative body is asked for by {due}.',
      lapsed:
        'The recommendation became final because review by the legislative body was not asked for by {due}.',
    },
    consequence: {
      kind: 'lifecycle_outcome',
      text: "If no one asks the legislative body to review the recommendation within 21 days, the planning commission's recommendation becomes final action. No court has settled whether the court appeal window runs from the commission's vote or from day 21; Chiban shows the earlier date, the vote.",
    },
    allowedAdjustments: [],
    onlyWhen: REGIME_2111,
  }),
  clock({
    key: 'ky.ma.post_request_deadline',
    label: 'Legislative body deadline after a review request',
    citation: { label: 'KRS 100.2111', url: KRS_100_2111 },
    startEvent: KY_MA_EVENTS.reviewRequested,
    anchorEvent: KY_MA_EVENTS.recommendationMade,
    satisfiedBy: ['final_action_taken'],
    days: 90,
    consequence: {
      kind: 'none_stated',
      text: "KRS 100.2111 sets no deadline for the legislative body after a review request; this deadline comes from the city or county's ordinance.",
    },
    onlyWhen: [
      REGIME_2111,
      { fact: 'localOption', option: 'map_amendment_post_request_deadline', is: true },
    ],
  }),
  clock({
    key: 'ky.appeal.court',
    label: 'Circuit Court appeal of the final action',
    citation: { label: 'KRS 100.347', url: krs(KY_STATUTE_IDS.krs100347) },
    startEvent: 'final_action_taken',
    days: 30,
    clockType: 'filing_window',
    whose: 'third_party',
    consequence: {
      kind: 'appeal_untimely',
      text: 'An appeal filed in Circuit Court after this date is untimely.',
    },
    extension: { allowed: false, note: 'KRS 100.347 provides no extension.' },
    allowedAdjustments: [],
    closureRelief: false,
  }),
]
