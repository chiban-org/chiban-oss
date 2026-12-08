import type { Tx } from '@/db/client'
import type { townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { loadEntry, type ReversalDeps } from '@/features/ledger/reversalSupport'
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
  | 'payee_not_payer'

export interface LedgerPart {
  entryId: string | null
  cents: number
  pending: boolean
  refundObjectId: string | null
}

export interface PaidPerson {
  name: string
  userId: string | null
}

export interface LedgerScope {
  entryId: string | undefined
  wanted: number
  payee: PaidPerson
  actor: Actor
  signal: AbortSignal
  deps?: ReversalDeps
}

const NO_LEDGER: LedgerPart = { entryId: null, cents: 0, pending: false, refundObjectId: null }

function samePerson(payee: PaidPerson, payer: PaidPerson): boolean {
  if (payee.userId !== null && payee.userId === payer.userId) return true
  return payee.name.trim().toLowerCase() === payer.name.trim().toLowerCase()
}

async function payerMatches(tx: Tx, entryId: string, payee: PaidPerson): Promise<boolean> {
  const entry = await loadEntry(tx, entryId)
  if (entry === undefined || entry.processor === null) return true
  return samePerson(payee, { name: entry.payerName, userId: entry.payerUserId })
}

export async function reverseLedgerPart(
  tx: Tx,
  payable: PayableRow,
  scope: LedgerScope,
): Promise<Result<LedgerPart, LedgerPartError>> {
  if (scope.wanted <= 0) return ok(NO_LEDGER)
  if (scope.entryId === undefined) return err('entry_required')
  if (!(await payerMatches(tx, scope.entryId, scope.payee))) return err('payee_not_payer')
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
    scope.deps,
  )
  if (!refunded.ok) {
    const error = refunded.error
    return err(error === 'forbidden' || error === 'not_a_payment' ? error : 'over_reversed')
  }
  const { pending, refundObjectId, entryId } = refunded.value
  if (!pending) await lowerRefundedLines(tx, payable, plan.value)
  return ok({ entryId, cents, pending, refundObjectId })
}
