import type { ClockRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_REVIEW_KEY = 'ky.cup.annual_review'
export const KY_REVIEW_NOTICE_KEY = 'ky.cup.review_hearing_notice'

const CITATION = { label: 'KRS 100.237(4)', url: krs(KY_STATUTE_IDS.krs100237) }
const NO_EXTENSION = { allowed: false as const, note: 'KRS 100.237(4) provides no extension.' }

export const KY_PERMIT_REVIEW_RULES: ClockRule[] = [
  {
    kind: 'clock',
    key: KY_REVIEW_KEY,
    version: 1,
    label: 'Review the conditional use permit',
    citation: CITATION,
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'permit_issued',
    length: { unit: 'months', value: 12 },
    recurrence: { every: { unit: 'months', value: 12 } },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.237(4) requires a review at least once a year and states no consequence for a late one. A review that finds non-compliance goes to the board of adjustment.',
    },
    extension: NO_EXTENSION,
    waivable: false,
    allowedAdjustments: [],
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'clock',
    key: KY_REVIEW_NOTICE_KEY,
    version: 1,
    label: 'Give the landowner notice of the revocation hearing',
    citation: CITATION,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'review_hearing_scheduled',
    length: { unit: 'days', value: 7 },
    direction: 'before',
    cancelledBy: 'review_hearing_scheduled',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.237(4) requires notice of the time and place of the hearing to the landowner at least one week before it.',
    },
    extension: NO_EXTENSION,
    waivable: false,
    allowedAdjustments: [],
    overridePolicy: { policy: 'fixed' },
  },
]
