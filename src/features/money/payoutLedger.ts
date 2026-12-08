import { and, eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { escrowEntries, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { assessedLines, lineKey } from '@/features/ledger/lineTotals'
import { netAllocations } from '@/features/ledger/reversalAllocations'
import { refundEntry } from '@/features/ledger/reversals'
import type { AllocationInput } from '@/features/ledger/types'
import { loadPack } from '@/features/packs/loadPack'
import type { RefundRule } from '@/features/packs/schema/vocabulary/refunds'
import { err, ok, type Result } from '@/types/result'
import { type Cut, insertLowered, lineCutsOf, refundRuleIn } from './settleRefund'

type PayableRow = typeof townPayables.$inferSelect

export type LedgerPartError =
  | 'entry_required'
  | 'over_reversed'
  | 'not_a_payment'
  | 'forbidden'
  | 'not_this_account'

interface Plan {
  allocations: AllocationInput[]
  rule: RefundRule | null
}

async function refundLinePlan(
  tx: Tx,
  payable: PayableRow,
  entryId: string,
  rule: RefundRule,
): Promise<AllocationInput[] | null> {
  const net = (await netAllocations(tx, entryId)).filter(
    (n) =>
      n.cents > 0 &&
      n.allocation.targetKind === 'fee_assessment_line' &&
      n.allocation.applicationId === payable.caseId,
  )
  const out: AllocationInput[] = []
  let left = payable.ledgerRefundableCents
  for (const code of rule.lines) {
    for (const n of net.filter((x) => x.allocation.feeCode === code)) {
      const cents = Math.min(left, n.cents)
      if (cents <= 0) continue
      out.push({ ...n.allocation, amountCents: -cents })
      left -= cents
    }
  }
  return left > 0 ? null : out
}

function escrowReversal(payable: PayableRow): AllocationInput {
  return {
    targetKind: 'escrow_deposit',
    ...(payable.caseKind === 'application' ? { applicationId: payable.caseId } : {}),
    amountCents: -payable.ledgerRefundableCents,
  }
}

async function depositOfAccount(tx: Tx, payable: PayableRow, entryId: string): Promise<boolean> {
  const [deposit] = await tx
    .select({ id: escrowEntries.id })
    .from(escrowEntries)
    .where(
      and(
        eq(escrowEntries.accountId, payable.sourceKey),
        eq(escrowEntries.ledgerEntryId, entryId),
        eq(escrowEntries.kind, 'deposit'),
      ),
    )
  return deposit !== undefined
}

async function planFor(
  tx: Tx,
  payable: PayableRow,
  entryId: string,
): Promise<Result<Plan, 'over_reversed' | 'not_this_account'>> {
  if (payable.kind === 'escrow_refund') {
    return (await depositOfAccount(tx, payable, entryId))
      ? ok({ rule: null, allocations: [escrowReversal(payable)] })
      : err('not_this_account')
  }
  const rule =
    payable.kind === 'refund' ? refundRuleIn(loadPack().refunds, payable.sourceKey) : undefined
  if (rule === undefined || payable.caseKind !== 'application') return err('over_reversed')
  const allocations = await refundLinePlan(tx, payable, entryId, rule)
  return allocations === null ? err('over_reversed') : ok({ rule, allocations })
}

async function lowerRefundedLines(tx: Tx, payable: PayableRow, plan: Plan): Promise<void> {
  if (plan.rule === null) return
  const lines = await assessedLines(tx, payable.caseId)
  const cuts: Cut[] = plan.allocations.flatMap((a) => {
    const line = lines.find(
      (l) => lineKey(l.stage, l.feeCode) === lineKey(a.stage ?? '', a.feeCode ?? ''),
    )
    return line === undefined ? [] : [{ line, cents: -a.amountCents }]
  })
  await insertLowered(tx, cuts, plan.rule)
  await tx
    .update(townPayables)
    .set({ lineCuts: lineCutsOf(cuts) })
    .where(eq(townPayables.id, payable.id))
}

export async function reverseLedgerPart(
  tx: Tx,
  payable: PayableRow,
  scope: { entryId: string | undefined; actor: Actor; signal: AbortSignal },
): Promise<Result<string | null, LedgerPartError>> {
  if (payable.ledgerRefundableCents === 0) return ok(null)
  if (scope.entryId === undefined) return err('entry_required')
  const plan = await planFor(tx, payable, scope.entryId)
  if (!plan.ok) return plan
  const refunded = await refundEntry(
    tx,
    scope.actor,
    {
      entryId: scope.entryId,
      amountCents: payable.ledgerRefundableCents,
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
  return ok(refunded.value.entryId)
}
