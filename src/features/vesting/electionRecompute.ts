import { and, desc, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions, feeAssessments } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { loadActor } from '@/features/auth/actor'
import { assessFees } from '@/features/fees/assess'
import type { FeeComputation } from '@/features/fees/computeFees'
import type { FeeStage } from '@/features/fees/feeSchema'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { ELECT_VERSION_STEP } from './elections'

const ADDITIVE_STAGES: readonly string[] = ['at_renewal']

const ELECTION_JOB: AnyActor = { kind: 'system', job: 'lifecycle.elect_version' }

async function electionRecorder(tx: Tx, ref: CaseRef, signal: AbortSignal): Promise<AnyActor> {
  const [row] = await tx
    .select({ recordedBy: caseTransitions.recordedBy })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.stepType, ELECT_VERSION_STEP),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  const userId = row?.recordedBy ?? null
  return (userId === null ? null : await loadActor(tx, userId, signal)) ?? ELECTION_JOB
}

async function latestByStage(tx: Tx, applicationId: string) {
  const rows = await tx
    .select()
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, applicationId))
    .orderBy(desc(feeAssessments.sequence))
  const latest = new Map<string, (typeof rows)[number]>()
  for (const row of rows) if (!latest.has(row.stage)) latest.set(row.stage, row)
  return [...latest.values()]
}

export async function recomputeUnpaidFees(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  if (ref.kind !== 'application') return
  const balance = await feeBalance(tx, ref.id, signal)
  if (balance.pendingAttempts > 0 || balance.unknownAttempts > 0) return
  const paidStages = new Set(balance.lines.filter((l) => l.paidCents > 0).map((l) => l.stage))
  const actor = await electionRecorder(tx, ref, signal)
  for (const row of await latestByStage(tx, ref.id)) {
    const empty = (row.computation as FeeComputation).lines.length === 0
    if (empty || paidStages.has(row.stage) || ADDITIVE_STAGES.includes(row.stage)) continue
    await assessFees(tx, ref.id, row.stage, actor, signal, undefined, on)
  }
}
