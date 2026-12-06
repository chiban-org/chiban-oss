import type { PackRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_AA_DECISION_KEY = 'ky.aa.decision'
export const KY_ADMIN_TO_BOA_KEY = 'ky.appeal.admin_to_boa'
export const KY_BOA_COURT_KEY = 'ky.appeal.boa_court'

export const KY_BOA_APPEAL_RULES: PackRule[] = [
  {
    kind: 'clock',
    key: KY_AA_DECISION_KEY,
    version: 1,
    label: 'Board of Adjustment decision on an administrative appeal',
    citation: { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) },
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'application_received',
    length: { unit: 'days', value: 60 },
    direction: 'after',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.263 requires the board to decide the appeal within 60 days and states no consequence for a late decision. The appeal shows as overdue.',
    },
    extension: { allowed: false, note: 'KRS 100.263 provides no extension.' },
    waivable: false,
    satisfiedBy: ['decided', 'issued'],
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'clock',
    key: KY_ADMIN_TO_BOA_KEY,
    version: 1,
    label: 'Appeal of an administrative decision to the Board of Adjustment',
    citation: { label: 'KRS 100.261', url: krs(KY_STATUTE_IDS.krs100261) },
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'administrative_decision',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: {
      kind: 'appeal_untimely',
      text: 'An appeal filed with the administrative official and the board after this date is untimely (KRS 100.261).',
    },
    extension: {
      allowed: false,
      note: "30 days after the appellant or agent receives notice of the official's action (KRS 100.261). Chiban shows the window from the decision date, the earliest day notice can arrive; at filing the form records the receipt date and the late-filing warning counts from it.",
    },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'clock',
    key: KY_BOA_COURT_KEY,
    version: 1,
    label: 'Circuit Court appeal of a Board of Adjustment decision',
    citation: { label: 'KRS 100.347(1), (5)', url: krs(KY_STATUTE_IDS.krs100347) },
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'board_vote',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: {
      kind: 'appeal_untimely',
      text: 'An appeal filed in Circuit Court after this date is untimely.',
    },
    extension: { allowed: false, note: 'KRS 100.347 provides no extension.' },
    waivable: false,
    allowedAdjustments: [],
    closureRelief: false,
    overridePolicy: { policy: 'fixed' },
  },
]
