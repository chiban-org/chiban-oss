import type { FormField } from '@/features/forms/formSchema'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  PackManifest,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS_KEY, XX_SITE_REVIEW } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

export const XX_EXTENSION_CITATION = {
  label: 'Vellmora Permit Act 15',
  url: 'https://laws.example/vellmora/permit-act',
}

export const EXTENSION_DAYS = 'extension_days'

export const DAYS_FIELD: FormField = {
  key: EXTENSION_DAYS,
  label: 'Days of extension',
  type: 'integer',
  required: true,
}

export const XX_EXTENSION_MOVES = {
  board: 'extend_by_board',
  businessDays: 'extend_in_business_days',
  applicant: 'extend_for_applicant',
  uncapped: 'extend_without_cap',
  silenceOff: 'extend_and_waive_silence',
} as const

type KindFields = NonNullable<ClockRule['extensionKinds']>[number]

const kind = (fields: Omit<KindFields, 'citation'>): KindFields => ({
  ...fields,
  citation: XX_EXTENSION_CITATION,
})

export const XX_SR_EXTENSION_KINDS: KindFields[] = [
  kind({
    key: 'board_good_cause',
    label: 'Good cause found by the board',
    actors: ['land_board'],
    cap: { count: 1 },
  }),
  kind({
    key: 'staff_business_days',
    label: 'Staff extension in business days',
    actors: ['official'],
    unit: 'business_days',
  }),
  kind({
    key: 'applicant_request',
    label: 'Extension the applicant asked for',
    actors: ['applicant'],
    cap: { totalDays: 215 },
  }),
  kind({
    key: 'agreed_extension',
    label: 'Extension agreed with the applicant',
    actors: ['official'],
  }),
  kind({
    key: 'waives_silence',
    label: 'Extension that gives up the grant by silence',
    actors: ['official'],
    switchesOffConsequence: true,
  }),
]

export function extendMove(
  key: string,
  actors: string[],
  effect: Record<string, unknown>,
  fields: FormField[] = [DAYS_FIELD],
): LifecycleTransition {
  return {
    key,
    label: `Extend: ${key}`,
    from: 'before_land_board',
    action: { type: 'staff_action', extraFields: fields },
    actors,
    effects: [{ ...effect, type: effect.type as 'extend_clock' }],
  }
}

const srMove = (key: string, actors: string[], kindKey: string) =>
  extendMove(key, actors, {
    type: 'extend_clock',
    clock: XX_SR_DECISION_KEY,
    kind: kindKey,
    daysField: EXTENSION_DAYS,
  })

const SR_MOVES: LifecycleTransition[] = [
  srMove(XX_EXTENSION_MOVES.board, ['land_board'], 'board_good_cause'),
  srMove(XX_EXTENSION_MOVES.businessDays, ['official'], 'staff_business_days'),
  srMove(XX_EXTENSION_MOVES.applicant, ['applicant', 'official'], 'applicant_request'),
  srMove(XX_EXTENSION_MOVES.uncapped, ['official'], 'agreed_extension'),
  srMove(XX_EXTENSION_MOVES.silenceOff, ['official'], 'waives_silence'),
]

export function withReviewMoves(moves: readonly LifecycleTransition[]) {
  return (lifecycle: Lifecycle): Lifecycle =>
    lifecycle.key === XX_REVIEW_PROCESS_KEY
      ? { ...lifecycle, transitions: [...lifecycle.transitions, ...moves] }
      : lifecycle
}

export function rulesWith(
  patch: Readonly<Record<string, Partial<ClockRule>>>,
  added: PackRule[] = [],
) {
  return [
    ...XX_LIFECYCLE.manifest.rules.map((r) =>
      r.kind === 'clock' && patch[r.key] !== undefined ? { ...r, ...patch[r.key] } : r,
    ),
    ...added,
  ]
}

export function siteReviewBinding(keys: readonly string[]): PackManifest['classifications'] {
  return XX_LIFECYCLE.manifest.classifications.map((c) =>
    c.key === XX_SITE_REVIEW.key
      ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, ...keys] }
      : c,
  )
}

export const XX_EXTENSION_KINDS: StatePack = xxLifecycleWith(withReviewMoves(SR_MOVES), {
  rules: rulesWith({ [XX_SR_DECISION_KEY]: { extensionKinds: XX_SR_EXTENSION_KINDS } }),
})
