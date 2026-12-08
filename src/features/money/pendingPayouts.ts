import { and, eq, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { refundRequests, townPayablePayouts, townPayables } from '@/db/schema'
import type { AllocationInput } from '@/features/ledger/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { lowerRefundedLines } from './payoutPlan'
import { refundRuleIn } from './settleRefund'

export type RefundOutcome = { ledgerEntryId: string } | 'failed'

type PayoutRow = typeof townPayablePayouts.$inferSelect

async function pendingPayout(tx: Tx, refundObjectId: string): Promise<PayoutRow | undefined> {
  const [row] = await tx
    .select()
    .from(townPayablePayouts)
    .where(
      and(
        eq(townPayablePayouts.refundObjectId, refundObjectId),
        eq(townPayablePayouts.status, 'pending'),
      ),
    )
  return row
}

async function lockedPayable(tx: Tx, payableId: string) {
  const [peek] = await tx.select().from(townPayables).where(eq(townPayables.id, payableId))
  if (peek === undefined) return undefined
  await lockClosuresShared(tx)
  await lockCaseRow(tx, { kind: peek.caseKind, id: peek.caseId })
  const [row] = await tx
    .select()
    .from(townPayables)
    .where(eq(townPayables.id, payableId))
    .for('update')
  return row
}

async function plannedAllocations(tx: Tx, refundObjectId: string): Promise<AllocationInput[]> {
  const [request] = await tx
    .select()
    .from(refundRequests)
    .where(eq(refundRequests.refundObjectId, refundObjectId))
  return (request?.allocations as AllocationInput[] | undefined) ?? []
}

async function paidInFull(tx: Tx, payable: typeof townPayables.$inferSelect): Promise<boolean> {
  const [row] = await tx
    .select({
      paid: sql<number>`coalesce(sum(${townPayablePayouts.cents}) filter (where ${townPayablePayouts.status} = 'paid'), 0)::int`,
      pending: sql<number>`count(*) filter (where ${townPayablePayouts.status} = 'pending')::int`,
    })
    .from(townPayablePayouts)
    .where(eq(townPayablePayouts.payableId, payable.id))
  return (row?.pending ?? 0) === 0 && (row?.paid ?? 0) >= payable.ledgerRefundableCents
}

export async function settlePendingPayout(
  tx: Tx,
  refundObjectId: string,
  outcome: RefundOutcome,
): Promise<void> {
  const payout = await pendingPayout(tx, refundObjectId)
  if (payout === undefined) return
  const payable = await lockedPayable(tx, payout.payableId)
  if (payable === undefined) return
  if (outcome === 'failed') {
    await tx
      .update(townPayablePayouts)
      .set({ status: 'failed' })
      .where(eq(townPayablePayouts.id, payout.id))
    return
  }
  const rule =
    payable.kind === 'refund' ? refundRuleIn(loadPack().refunds, payable.sourceKey) : undefined
  await lowerRefundedLines(tx, payable, {
    rule: rule ?? null,
    allocations: await plannedAllocations(tx, refundObjectId),
  })
  await tx
    .update(townPayablePayouts)
    .set({ status: 'paid', ledgerEntryId: outcome.ledgerEntryId })
    .where(eq(townPayablePayouts.id, payout.id))
  if (await paidInFull(tx, payable)) {
    await tx
      .update(townPayables)
      .set({ closedOn: payout.paidOn })
      .where(eq(townPayables.id, payable.id))
  }
}

export async function settleFailedRefunds(
  tx: Tx,
  refunds: readonly { objectId: string; status: string }[],
): Promise<void> {
  for (const refund of refunds) {
    if (refund.status === 'failed') await settlePendingPayout(tx, refund.objectId, 'failed')
  }
}
