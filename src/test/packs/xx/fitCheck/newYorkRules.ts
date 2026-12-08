import type { ClockRule, PackEvent } from '@/features/packs/schema'

export const XX_NY_REVIEW_ACT = {
  label: 'Vellmora Environmental Review Act 617',
  url: 'https://laws.example/vellmora/environmental-review-act',
}
export const XX_NY_REFERRAL_ACT = {
  label: 'Vellmora Municipal Act 239',
  url: 'https://laws.example/vellmora/municipal-act',
}
export const XX_NY_LAND_USE_ACT = {
  label: 'Vellmora Land Use Act 274',
  url: 'https://laws.example/vellmora/land-use-act',
}

export const XX_NY_SEQRA_COMPLETE = 'xx.seqra_complete'
export const XX_NY_REFERRAL_SENT = 'xx.ny_referral_sent'
export const XX_NY_REFERRAL_ANSWERED = 'xx.ny_referral_answered'
export const XX_NY_COUNTY_DISAPPROVED = 'xx.county_disapproved'
export const XX_NY_COUNTY_SILENT = 'xx.county_silent'

export const XX_NY_DECISION = 'xx.ny.decision'
export const XX_NY_COUNTY_REPLY = 'xx.ny.county_reply'

const SHARED = {
  kind: 'clock',
  version: 1,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
} as const

export const XX_NY_RULES: ClockRule[] = [
  {
    ...SHARED,
    key: XX_NY_DECISION,
    label: 'Decide after the lead agency review',
    citation: XX_NY_LAND_USE_ACT,
    clockType: 'action_due',
    whose: 'board',
    startEvent: XX_NY_SEQRA_COMPLETE,
    length: { unit: 'days', value: 62 },
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    satisfiedBy: ['decided'],
  },
  {
    ...SHARED,
    key: XX_NY_COUNTY_REPLY,
    label: 'County reply to the referral',
    citation: XX_NY_REFERRAL_ACT,
    clockType: 'action_due',
    whose: 'third_party',
    startEvent: XX_NY_REFERRAL_SENT,
    length: { unit: 'days', value: 30 },
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'A county that does not reply in time is taken to make no recommendation, and the board may act.',
    },
    satisfiedBy: [XX_NY_REFERRAL_ANSWERED],
  },
]

export const XX_NY_EVENTS: PackEvent[] = [
  { key: XX_NY_SEQRA_COMPLETE, label: 'Lead agency review complete' },
  { key: XX_NY_REFERRAL_SENT, label: 'Referred to the county' },
  { key: XX_NY_REFERRAL_ANSWERED, label: 'County replied' },
  { key: XX_NY_COUNTY_DISAPPROVED, label: 'County disapproved' },
  { key: XX_NY_COUNTY_SILENT, label: 'No county reply in time' },
]
