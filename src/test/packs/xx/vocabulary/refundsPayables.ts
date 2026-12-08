import type { FormField } from '@/features/forms/formSchema'
import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import { withReviewMoves } from '@/test/packs/xx/vocabulary/clockExtensions'

export const XX_PAYABLE_CITATION = {
  label: 'Vellmora Permit Act 32',
  url: 'https://laws.example/vellmora/permit-act',
}

export const OWED_FIELD = 'owed'

const OWED: FormField = { key: OWED_FIELD, label: 'Amount owed', type: 'money', required: true }

export const XX_PAYABLE_MOVES = {
  refund: 'owe_refund',
  interest: 'owe_interest',
  penalty: 'owe_penalty',
} as const

function oweMove(key: string, effect: Record<string, unknown>, fields: FormField[] = []) {
  const move: LifecycleTransition = {
    key,
    label: `Record what the town owes: ${key}`,
    from: 'before_land_board',
    action: { type: 'staff_action', extraFields: fields },
    actors: ['official'],
    effects: [{ ...effect, type: 'town_owes' }],
    citation: XX_PAYABLE_CITATION,
  }
  return move
}

const MOVES: LifecycleTransition[] = [
  oweMove(XX_PAYABLE_MOVES.refund, { kind: 'refund', centsField: OWED_FIELD }, [OWED]),
  oweMove(XX_PAYABLE_MOVES.interest, {
    kind: 'interest',
    cents: 10000,
    accrual: { kind: 'interest', bpsPerYear: 900 },
  }),
  oweMove(XX_PAYABLE_MOVES.penalty, {
    kind: 'penalty',
    cents: 2000,
    accrual: { kind: 'per_day', cents: 100, capCents: 5000 },
  }),
]

export const XX_PAYABLES: StatePack = xxLifecycleWith(withReviewMoves(MOVES), {
  payableKinds: [
    { kind: 'refund', citation: XX_PAYABLE_CITATION },
    { kind: 'interest', citation: XX_PAYABLE_CITATION },
    { kind: 'penalty', payeeAnyone: true, citation: XX_PAYABLE_CITATION },
  ],
})
