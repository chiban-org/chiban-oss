import type { ClockRule } from '@/features/packs/schema'

export const XX_SR_CITATION = {
  label: 'Vellmora Permit Act 12',
  url: 'https://laws.example/vellmora/permit-act',
}

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: XX_SR_CITATION,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
} as const

export const XX_SR_DECISION_KEY = 'xx.sr.decision'
export const XX_SR_COURT_WINDOW_KEY = 'xx.sr.court_window'
export const XX_SR_RECORD_GRANT_KEY = 'xx.sr.record_grant'

export const XX_SR_RULES: ClockRule[] = [
  {
    ...SHARED,
    key: XX_SR_DECISION_KEY,
    label: 'Land board decision deadline',
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'xx.review_opened',
    length: { unit: 'days', value: 30 },
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'If the land board does not decide in time and the town has not turned off grants by silence, the site plan is granted by operation of law.',
    },
    extension: { allowed: true, by: 'board_good_cause' },
    satisfiedBy: ['decided'],
  },
  {
    ...SHARED,
    key: XX_SR_COURT_WINDOW_KEY,
    label: 'Court challenge window',
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'xx.granted_by_silence',
    length: { unit: 'days', value: 30 },
    consequence: { kind: 'none_stated', text: 'A challenge filed after this date is late.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
  },
  {
    ...SHARED,
    key: XX_SR_RECORD_GRANT_KEY,
    label: 'Record the decision with the registry',
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'issued',
    length: { unit: 'days', value: 90 },
    consequence: { kind: 'none_stated', text: 'The registry shows the decision as unrecorded.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
  },
]
