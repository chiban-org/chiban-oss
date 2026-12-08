import type { FormField } from '@/features/forms/formSchema'
import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import { withReviewMoves } from '@/test/packs/xx/vocabulary/clockExtensions'

export const XX_ESCROW_CITATION = {
  label: 'Vellmora Fee Act 5',
  url: 'https://laws.example/vellmora/fee-act',
}

export const XX_REVIEW_ESCROW = 'xx.review_escrow'
export const XX_ESCROW_LOW = 'xx.escrow_low'
export const ESCROW_INITIAL_FIELD = 'escrow_initial'
export const XX_ESCROW_MOVES = { open: 'open_review_escrow', close: 'close_review_escrow' } as const

const INITIAL: FormField = {
  key: ESCROW_INITIAL_FIELD,
  label: 'Initial escrow deposit',
  type: 'money',
  required: true,
}

const MOVES: LifecycleTransition[] = [
  {
    key: XX_ESCROW_MOVES.open,
    label: 'Open the review escrow',
    from: 'lodged',
    action: { type: 'staff_action', extraFields: [INITIAL] },
    actors: ['official'],
    effects: [
      { type: 'open_escrow', kind: XX_REVIEW_ESCROW, initialCentsField: ESCROW_INITIAL_FIELD },
    ],
    citation: XX_ESCROW_CITATION,
  },
  {
    key: XX_ESCROW_MOVES.close,
    label: 'Close the review escrow',
    from: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'close_escrow', kind: XX_REVIEW_ESCROW }],
    citation: XX_ESCROW_CITATION,
  },
]

const OPEN_WHILE_FUNDED: DisclosureRule = {
  caseKind: 'application',
  disclosable: { fact: 'hold', kind: XX_ESCROW_LOW, active: false },
  citation: XX_ESCROW_CITATION,
}

export const XX_ESCROW: StatePack = xxLifecycleWith(withReviewMoves(MOVES), {
  payableKinds: [{ kind: 'escrow_refund', payeeAnyone: true, citation: XX_ESCROW_CITATION }],
  escrowKinds: [
    {
      key: XX_REVIEW_ESCROW,
      label: 'Review escrow',
      lowBalanceBps: 3000,
      holdKind: XX_ESCROW_LOW,
      interest: { minBalanceCents: 100000, bpsPerYear: 100 },
      citation: XX_ESCROW_CITATION,
    },
  ],
  holdKinds: [
    ...(XX_LIFECYCLE.manifest.holdKinds ?? []),
    {
      key: XX_ESCROW_LOW,
      label: 'Escrow below its floor',
      pausesClocks: [XX_SR_DECISION_KEY],
    },
  ],
  disclosure: [OPEN_WHILE_FUNDED],
})
