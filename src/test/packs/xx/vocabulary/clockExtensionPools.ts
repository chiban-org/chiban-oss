import type { ClockRule, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import {
  EXTENSION_DAYS,
  extendMove,
  rulesWith,
  siteReviewBinding,
  withReviewMoves,
} from './clockExtensions'

export const XX_CT_CITATION = {
  label: 'Vellmora Permit Act 16',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_CT_POOL = {
  key: 'xx.ct_pool',
  label: 'Hearing and decision extensions',
  capDays: 65,
  citation: XX_CT_CITATION,
}

export const XX_CT_CLOCKS = {
  hearingStart: 'xx.ct.hearing_start',
  hearingClose: 'xx.ct.hearing_close',
  decision: 'xx.ct.decision',
} as const

export const XX_CT_MOVES = {
  hearingStart: 'extend_hearing_start',
  hearingClose: 'extend_hearing_close',
  decision: 'extend_ct_decision',
} as const

const CT_KIND = 'ct_extension'

function ctClock(key: string, label: string): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: XX_CT_CITATION,
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'xx.review_opened',
    length: { unit: 'days', value: 60 },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: true, by: 'applicant_consent' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    extensionKinds: [
      {
        key: CT_KIND,
        label: 'Extension the applicant agreed to',
        actors: ['official'],
        citation: XX_CT_CITATION,
      },
    ],
    extensionPool: XX_CT_POOL.key,
  }
}

const CT_RULES: ClockRule[] = [
  ctClock(XX_CT_CLOCKS.hearingStart, 'Start the hearing'),
  ctClock(XX_CT_CLOCKS.hearingClose, 'Close the hearing'),
  ctClock(XX_CT_CLOCKS.decision, 'Decide after the hearing'),
]

const ctMove = (key: string, clock: string): LifecycleTransition =>
  extendMove(key, ['official'], {
    type: 'extend_clock',
    clock,
    kind: CT_KIND,
    daysField: EXTENSION_DAYS,
  })

const CT_MOVES: LifecycleTransition[] = [
  ctMove(XX_CT_MOVES.hearingStart, XX_CT_CLOCKS.hearingStart),
  ctMove(XX_CT_MOVES.hearingClose, XX_CT_CLOCKS.hearingClose),
  ctMove(XX_CT_MOVES.decision, XX_CT_CLOCKS.decision),
]

export const XX_EXTENSION_POOL: StatePack = xxLifecycleWith(withReviewMoves(CT_MOVES), {
  rules: rulesWith({}, CT_RULES),
  classifications: siteReviewBinding(CT_RULES.map((r) => r.key)),
  extensionPools: [XX_CT_POOL],
})
