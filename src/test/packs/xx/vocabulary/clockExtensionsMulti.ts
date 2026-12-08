import type { FormField } from '@/features/forms/formSchema'
import type { ClockRule, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import {
  DAYS_FIELD,
  EXTENSION_DAYS,
  extendMove,
  rulesWith,
  siteReviewBinding,
  withReviewMoves,
} from './clockExtensions'

const act = (n: number) => ({
  label: `Vellmora Permit Act ${String(n)}`,
  url: 'https://laws.example/vellmora/permit-act',
})

export const XX_MULTI_CLOCKS = {
  overall: 'xx.az.overall',
  substantive: 'xx.az.substantive',
  protection: 'xx.nj.protection',
} as const

export const XX_MULTI_MOVES = {
  extendBoth: 'extend_overall_and_substantive',
  withConsent: 'extend_with_consents',
  recordLapse: 'record_protection_lapse',
  revive: 'revive_protection',
} as const

export const CONSENT_PARTIES = ['applicant', 'other_local_government'] as const

function clock(key: string, label: string, days: number, kinds: ClockRule['extensionKinds']) {
  const rule: ClockRule = {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: act(17),
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'xx.review_opened',
    length: { unit: 'days', value: days },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: true, by: 'applicant_consent' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    extensionKinds: kinds,
  }
  return rule
}

const AZ_KINDS: ClockRule['extensionKinds'] = [
  {
    key: 'az_extension',
    label: 'Extension of the review periods',
    actors: ['official'],
    citation: act(17),
  },
  {
    key: 'az_consented',
    label: 'Extension with the consents of the parties',
    actors: ['official'],
    consents: { parties: [...CONSENT_PARTIES] },
    citation: act(18),
  },
]

const RULES: ClockRule[] = [
  clock(XX_MULTI_CLOCKS.overall, 'Overall review period', 120, AZ_KINDS),
  clock(XX_MULTI_CLOCKS.substantive, 'Substantive review period', 60, AZ_KINDS),
  clock(XX_MULTI_CLOCKS.protection, 'Protection after approval', 30, [
    {
      key: 'nj_revival',
      label: 'Late extension that revives the protection',
      actors: ['official'],
      revives: { withinDays: 30 },
      citation: act(19),
    },
  ]),
]

const consentField = (party: string): FormField => ({
  key: `consent_document_${party}`,
  label: `Consent of ${party}`,
  type: 'text',
  required: false,
})

const MOVES: LifecycleTransition[] = [
  extendMove(XX_MULTI_MOVES.extendBoth, ['official'], {
    type: 'extend_clocks',
    clocks: [XX_MULTI_CLOCKS.overall, XX_MULTI_CLOCKS.substantive],
    kind: 'az_extension',
    daysField: EXTENSION_DAYS,
    capFractionOf: { clock: XX_MULTI_CLOCKS.overall, numerator: 1, denominator: 4 },
  }),
  extendMove(
    XX_MULTI_MOVES.withConsent,
    ['official'],
    {
      type: 'extend_clock',
      clock: XX_MULTI_CLOCKS.overall,
      kind: 'az_consented',
      daysField: EXTENSION_DAYS,
    },
    [DAYS_FIELD, ...CONSENT_PARTIES.map(consentField)],
  ),
  {
    key: XX_MULTI_MOVES.recordLapse,
    label: 'Record that the protection lapsed',
    from: 'before_land_board',
    action: { type: 'record_lapse', clocks: [XX_MULTI_CLOCKS.protection] },
    actors: ['official'],
  },
  extendMove(XX_MULTI_MOVES.revive, ['official'], {
    type: 'extend_clock',
    clock: XX_MULTI_CLOCKS.protection,
    kind: 'nj_revival',
    daysField: EXTENSION_DAYS,
  }),
]

export const XX_EXTENSION_MULTI: StatePack = xxLifecycleWith(withReviewMoves(MOVES), {
  rules: rulesWith({}, RULES),
  classifications: siteReviewBinding(RULES.map((r) => r.key)),
})
