import type { PackRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_424_130 = { label: 'KRS 424.130(1)(d)', url: krs(KY_STATUTE_IDS.krs424130) } as const
const KRS_100_263 = { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) } as const

export const BOARD_OF_ADJUSTMENT_RULES: PackRule[] = [
  {
    kind: 'clock',
    key: 'ky.boa.appeal_publication_lead',
    version: 1,
    label: 'Publication of notice of an administrative appeal hearing',
    citation: KRS_424_130,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'acceptance_meeting_set',
    length: { unit: 'days', value: 7 },
    direction: 'before',
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.263 requires public notice under KRS Chapter 424. A publication later than this date does not meet KRS 424.130(1)(d).',
    },
    extension: { allowed: false, note: 'KRS 424.130(1)(d) fixes the publication window.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'notice_requirement',
    key: 'ky.boa.appeal_publication',
    version: 1,
    label: 'Newspaper notice of an administrative appeal hearing',
    citation: KRS_100_263,
    channel: 'newspaper',
    recipients: { public: true },
    leadRuleKey: 'ky.boa.appeal_publication_lead',
    earliestBefore: { unit: 'days', value: 21 },
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
  },
]
