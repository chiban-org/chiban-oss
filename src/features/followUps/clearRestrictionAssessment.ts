import { and, desc, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { feeAssessments } from '@/db/schema'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { FeeComputation, FeeLineResult } from '@/features/fees/computeFees'
import { payerSharesOf } from '@/features/fees/payerShares'
import type { FeeStageKey } from '@/features/ledger/types'

const REFUNDED_STEP = 'Refunded: no land use restriction was imposed'

function cleared(line: FeeLineResult, codes: ReadonlySet<string>): FeeLineResult {
  const { amount } = line
  if (!codes.has(line.code) || !('value' in amount) || amount.value === 0) return line
  const replaced =
    amount.source === 'manual_override'
      ? amount.replaced
      : { value: amount.value, source: amount.source }
  return {
    ...line,
    amount: { value: 0, source: 'manual_override', replaced },
    explanation: [...line.explanation, REFUNDED_STEP],
    ...(line.payerShares === undefined
      ? {}
      : { payerShares: line.payerShares.map((share) => ({ ...share, cents: 0 })) }),
  }
}

export async function clearRestrictionAssessment(
  tx: Tx,
  actor: AnyActor,
  input: { applicationId: string; stage: FeeStageKey; feeCodes: ReadonlySet<string> },
  signal: AbortSignal,
): Promise<void> {
  const [latest] = await tx
    .select()
    .from(feeAssessments)
    .where(
      and(
        eq(feeAssessments.applicationId, input.applicationId),
        eq(feeAssessments.stage, input.stage),
      ),
    )
    .orderBy(desc(feeAssessments.sequence))
    .limit(1)
  if (latest === undefined) return
  const before = latest.computation as FeeComputation
  const lines = before.lines.map((l) => cleared(l, input.feeCodes))
  const totalCents = lines.reduce((sum, l) => sum + ('value' in l.amount ? l.amount.value : 0), 0)
  if (totalCents === latest.totalCents) return
  const computation: FeeComputation = { ...before, lines, totalCents }
  await tx.insert(feeAssessments).values({
    applicationId: input.applicationId,
    stage: input.stage,
    sequence: latest.sequence + 1,
    scheduleVersionId: latest.scheduleVersionId,
    computation,
    payerShares: payerSharesOf(computation),
    totalCents,
    assessedBy: actorLabel(actor),
  })
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'fees.restriction_fees_cleared',
      entityType: 'application',
      entityId: input.applicationId,
      before: { assessmentId: latest.id, totalCents: latest.totalCents },
      after: { stage: input.stage, totalCents },
    },
    signal,
  )
}
