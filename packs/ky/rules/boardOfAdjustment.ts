import type { PackRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_100_263 = { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) } as const
const KRS_424_130 = { label: 'KRS 424.130(1)(d)', url: krs(KY_STATUTE_IDS.krs424130) } as const

export const KY_BOA_PUBLICATION_LEAD_KEY = 'ky.boa.appeal_publication_lead'
export const KY_BOA_PUBLICATION_KEY = 'ky.boa.appeal_publication'
export const KY_BOA_HEARING_PUBLICATION_KEY = 'ky.boa.hearing_publication'

export const BOARD_OF_ADJUSTMENT_RULES: PackRule[] = [
  {
    kind: 'clock',
    key: KY_BOA_PUBLICATION_LEAD_KEY,
    version: 1,
    label: 'Publication of notice of a Board of Adjustment hearing',
    citation: KRS_424_130,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'acceptance_meeting_set',
    length: { unit: 'days', value: 7 },
    direction: 'before',
    consequence: {
      kind: 'none_stated',
      text: 'The hearing notice is published once, not less than 7 nor more than 21 days before the hearing (KRS 424.130(1)(d)). A publication later than this date does not meet that window.',
    },
    extension: { allowed: false, note: 'KRS 424.130(1)(d) fixes the publication window.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'notice_requirement',
    key: KY_BOA_PUBLICATION_KEY,
    version: 1,
    label: 'Newspaper notice of an administrative appeal hearing',
    citation: KRS_100_263,
    channel: 'newspaper',
    recipients: { public: true },
    leadRuleKey: KY_BOA_PUBLICATION_LEAD_KEY,
    earliestBefore: { unit: 'days', value: 21 },
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
  },
  {
    kind: 'notice_requirement',
    key: KY_BOA_HEARING_PUBLICATION_KEY,
    version: 1,
    label: 'Newspaper notice of a variance or conditional use hearing',
    citation: KRS_424_130,
    channel: 'newspaper',
    recipients: { public: true },
    leadRuleKey: KY_BOA_PUBLICATION_LEAD_KEY,
    earliestBefore: { unit: 'days', value: 21 },
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
  },
]
