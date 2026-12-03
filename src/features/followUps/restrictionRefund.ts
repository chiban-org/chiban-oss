import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { ledgerAllocations, ledgerEntries } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { clearRestrictionAssessment } from '@/features/followUps/clearRestrictionAssessment'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { feeBalance } from '@/features/ledger/feeBalance'
import { netAllocations } from '@/features/ledger/reversalAllocations'
import { type RefundError, type ReversalDeps, refundEntry } from '@/features/ledger/reversals'
import type { AllocationInput } from '@/features/ledger/types'
import { activePack } from '@/features/packs/registry'
import { err, ok, type Result } from '@/types/result'

export type RestrictionRefundError = 'no_refund_due' | RefundError

interface PaymentRefund {
  entryId: string
  allocations: AllocationInput[]
}

async function clerkPayments(
  db: Db,
  applicationId: string,
  codes: ReadonlySet<string>,
): Promise<PaymentRefund[]> {
  const entries = await db
    .selectDistinct({ id: ledgerEntries.id })
    .from(ledgerAllocations)
    .innerJoin(ledgerEntries, eq(ledgerEntries.id, ledgerAllocations.entryId))
    .where(
      and(
        eq(ledgerEntries.entryType, 'payment'),
        eq(ledgerAllocations.applicationId, applicationId),
        inArray(ledgerAllocations.feeCode, [...codes]),
      ),
    )
  const refunds: PaymentRefund[] = []
  for (const entry of entries) {
    const allocations = (await netAllocations(db, entry.id))
      .filter(
        (n) =>
          n.cents > 0 &&
          n.allocation.targetKind === 'fee_assessment_line' &&
          n.allocation.applicationId === applicationId &&
          codes.has(n.allocation.feeCode ?? ''),
      )
      .map((n) => ({ ...n.allocation, amountCents: n.cents }))
    if (allocations.length > 0) refunds.push({ entryId: entry.id, allocations })
  }
  return refunds
}

export async function refundRestrictionFees(
  db: Db,
  actor: Actor,
  input: { applicationId: string },
  signal: AbortSignal,
  deps: ReversalDeps = {},
): Promise<Result<{ refundedCents: number; pending: boolean }, RestrictionRefundError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'payment.refund_void_correct', signal))) {
    return err('forbidden')
  }
  const fee = activePack().restrictionFee
  const due = await restrictionFeeRefundDue(db, input.applicationId, signal)
  if (fee === null || due === null) return err('no_refund_due')
  const codes = new Set([fee.filingFeeCode, fee.completionFeeCode])
  const stages = new Set(
    (await feeBalance(db, input.applicationId, signal)).lines
      .filter((l) => codes.has(l.feeCode))
      .map((l) => l.stage),
  )
  const reason = `No land use restriction was imposed (${fee.citation.label})`
  let refundedCents = 0
  let pending = false
  for (const payment of await clerkPayments(db, input.applicationId, codes)) {
    const amountCents = payment.allocations.reduce((sum, a) => sum + a.amountCents, 0)
    const refunded = await refundEntry(
      db,
      actor,
      { ...payment, amountCents, reason, applicationId: input.applicationId },
      signal,
      deps,
    )
    if (!refunded.ok) return err(refunded.error)
    refundedCents += amountCents
    pending = pending || refunded.value.pending
  }
  if (!pending) {
    await db.transaction(async (tx) => {
      for (const stage of stages) {
        await clearRestrictionAssessment(
          tx,
          actor,
          { applicationId: input.applicationId, stage, feeCodes: codes },
          signal,
        )
      }
    })
  }
  return ok({ refundedCents, pending })
}
