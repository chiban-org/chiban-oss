import { and, desc, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { feeAssessments } from '@/db/schema'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { FeeComputation } from '@/features/fees/computeFees'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { err, ok, type Result } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

const NOTHING_DUE: FeeComputation = { lines: [], totalCents: 0, complete: true }

export async function reverseApprovalFees(
  tx: Tx,
  actor: AnyActor,
  applicationId: string,
  signal: AbortSignal,
): Promise<Result<void, 'approval_fees_paid'>> {
  const [latest] = await tx
    .select()
    .from(feeAssessments)
    .where(
      and(eq(feeAssessments.applicationId, applicationId), eq(feeAssessments.stage, 'at_approval')),
    )
    .orderBy(desc(feeAssessments.sequence))
    .limit(1)
  if (latest === undefined || (latest.computation as FeeComputation).lines.length === 0) {
    return ok(undefined)
  }
  const balance = await feeBalance(tx, applicationId, signal)
  const paid = balance.lines.some((l) => l.stage === 'at_approval' && l.paidCents > 0)
  if (paid || balance.pendingAttempts > 0 || balance.unknownAttempts > 0) {
    return err('approval_fees_paid')
  }
  await tx.insert(feeAssessments).values({
    applicationId,
    stage: 'at_approval',
    sequence: latest.sequence + 1,
    scheduleVersionId: latest.scheduleVersionId,
    computation: NOTHING_DUE,
    totalCents: 0,
    assessedBy: actorLabel(actor),
  })
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'fees.assessment_reversed',
      entityType: 'application',
      entityId: applicationId,
      before: { assessmentId: latest.id, totalCents: latest.totalCents },
      after: { stage: 'at_approval', totalCents: 0 },
    },
    signal,
  )
  return ok(undefined)
}

export const REVERSE_FEES: EffectDef = {
  paramsSchema: EFFECT_PARAMS.reverse_fees,
  async apply(tx, ctx, params) {
    const leaving = params.leaving as StateCategory[]
    const leaves = leaving.includes(ctx.fromCategory) && !leaving.includes(ctx.toCategory)
    if (!leaves) return ok(undefined)
    const reversed = await reverseApprovalFees(tx, ctx.recordedBy, ctx.case.id, ctx.signal)
    return reversed.ok ? ok(undefined) : err('approval_fees_paid')
  },
}
