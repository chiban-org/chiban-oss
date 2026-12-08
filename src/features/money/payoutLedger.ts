import type { Tx } from '@/db/client'
import type { townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { refundEntry } from '@/features/ledger/reversals'
import { err, ok, type Result } from '@/types/result'
import { lowerRefundedLines, planFor } from './payoutPlan'

type PayableRow = typeof townPayables.$inferSelect

export type LedgerPartError =
  | 'entry_required'
  | 'over_reversed'
  | 'not_a_payment'
  | 'forbidden'
  | 'not_this_account'

export interface LedgerPart {
  entryId: string | null
  cents: number
}

export async function reverseLedgerPart(
  tx: Tx,
  payable: PayableRow,
  scope: { entryId: string | undefined; wanted: number; actor: Actor; signal: AbortSignal },
): Promise<Result<LedgerPart, LedgerPartError>> {
  if (scope.wanted <= 0) return ok({ entryId: null, cents: 0 })
  if (scope.entryId === undefined) return err('entry_required')
  const plan = await planFor(tx, payable, { entryId: scope.entryId, wanted: scope.wanted })
  if (!plan.ok) return plan
  const cents = -plan.value.allocations.reduce((sum, a) => sum + a.amountCents, 0)
  const refunded = await refundEntry(
    tx,
    scope.actor,
    {
      entryId: scope.entryId,
      amountCents: cents,
      reason: `Town payable ${payable.sourceKey} paid out`,
      allocations: plan.value.allocations,
    },
    scope.signal,
  )
  if (!refunded.ok) {
    const error = refunded.error
    return err(error === 'forbidden' || error === 'not_a_payment' ? error : 'over_reversed')
  }
  await lowerRefundedLines(tx, payable, plan.value)
  return ok({ entryId: refunded.value.entryId, cents })
}
