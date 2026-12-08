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
  scope: { entryId: string; wanted: number },
  rule: RefundRule,
): Promise<AllocationInput[]> {
  const { entryId } = scope
  const net = (await netAllocations(tx, entryId)).filter(
    (n) =>
      n.cents > 0 &&
      n.allocation.targetKind === 'fee_assessment_line' &&
      n.allocation.applicationId === payable.caseId,
  )
  const out: AllocationInput[] = []
  let left = scope.wanted
  for (const code of rule.lines) {
    for (const n of net.filter((x) => x.allocation.feeCode === code)) {
      const cents = Math.min(left, n.cents)
      if (cents <= 0) continue
      out.push({ ...n.allocation, amountCents: -cents })
      left -= cents
    }
  }
  return out
}

async function escrowReversal(
  tx: Tx,
  payable: PayableRow,
  scope: { entryId: string; wanted: number },
): Promise<AllocationInput[]> {
  const held = (await netAllocations(tx, scope.entryId))
    .filter((n) => n.allocation.targetKind === 'escrow_deposit')
    .reduce((sum, n) => sum + n.cents, 0)
  const cents = Math.min(scope.wanted, held)
  if (cents <= 0) return []
  return [
    {
      targetKind: 'escrow_deposit',
      ...(payable.caseKind === 'application' ? { applicationId: payable.caseId } : {}),
      amountCents: -cents,
    },
  ]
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

function planned(plan: Plan): Result<Plan, 'over_reversed'> {
  return plan.allocations.length === 0 ? err('over_reversed') : ok(plan)
}

async function planFor(
  tx: Tx,
  payable: PayableRow,
  scope: { entryId: string; wanted: number },
): Promise<Result<Plan, 'over_reversed' | 'not_this_account'>> {
  if (payable.kind === 'escrow_refund') {
    if (!(await depositOfAccount(tx, payable, scope.entryId))) return err('not_this_account')
    return planned({ rule: null, allocations: await escrowReversal(tx, payable, scope) })
  }
  const rule =
    payable.kind === 'refund' ? refundRuleIn(loadPack().refunds, payable.sourceKey) : undefined
  if (rule === undefined || payable.caseKind !== 'application') return err('over_reversed')
  return planned({ rule, allocations: await refundLinePlan(tx, payable, scope, rule) })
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
    .set({ lineCuts: [...payable.lineCuts, ...lineCutsOf(cuts)] })
    .where(eq(townPayables.id, payable.id))
}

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
