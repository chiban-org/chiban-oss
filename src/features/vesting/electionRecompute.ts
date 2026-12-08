import { desc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { applications, feeAssessments, users } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { pinnedKeysOf, recordChoice, type SettingChoice } from '@/features/config/resolveSetting'
import { getVersion } from '@/features/config/store'
import { assessFees, assessmentContext } from '@/features/fees/assess'
import type { FeeComputation } from '@/features/fees/computeFees'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { vestingRecordsOf } from './active'
import type { ElectionChoice } from './elections'
import { computeVestedFees } from './feeModes'

const ADDITIVE_STAGES: readonly string[] = ['at_renewal']

const ELECTION_JOB: AnyActor = { kind: 'system', job: 'lifecycle.elect_version' }

async function electionRecorder(
  tx: Tx,
  recordedBy: AnyActor,
  signal: AbortSignal,
): Promise<AnyActor> {
  if (recordedBy.kind === 'system') return ELECTION_JOB
  signal.throwIfAborted()
  const [user] = await tx
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.id, recordedBy.userId))
    .limit(1)
  return user?.isActive === true ? recordedBy : ELECTION_JOB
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

async function recomputedStages(tx: Tx, applicationId: string, signal: AbortSignal) {
  const balance = await feeBalance(tx, applicationId, signal)
  if (balance.pendingAttempts > 0 || balance.unknownAttempts > 0) return []
  const paidStages = new Set(balance.lines.filter((l) => l.paidCents > 0).map((l) => l.stage))
  return (await latestByStage(tx, applicationId)).filter((row) => {
    const empty = (row.computation as FeeComputation).lines.length === 0
    return !empty && !paidStages.has(row.stage) && !ADDITIVE_STAGES.includes(row.stage)
  })
}

async function electedFeeChoice(
  tx: Tx,
  ref: CaseRef,
  elected: { choice: ElectionChoice; on: CivilDate },
  signal: AbortSignal,
): Promise<SettingChoice | null> {
  const { choice, on } = elected
  if (choice.config_version_id !== undefined) {
    const version = await getVersion(tx, choice.config_version_id, signal)
    return version === null ? null : { versions: { use: version }, quantity: null }
  }
  const record = (await vestingRecordsOf(tx, ref)).find((r) => r.id === choice.vesting_record_id)
  const [key] = await pinnedKeysOf(tx, ref, 'fee_schedule', signal)
  if (record === undefined || key === undefined) return null
  const vested = await recordChoice(tx, record, { kind: 'fee_schedule', key, at: on }, signal)
  return vested.vested && vested.version !== null ? vested.choice : null
}

export async function electionFeesProblem(
  tx: Tx,
  ref: CaseRef,
  election: { choices: readonly ElectionChoice[]; on: CivilDate },
  signal: AbortSignal,
): Promise<'election_fees_incomplete' | null> {
  const choice = election.choices.find((c) => c.setting_kind === 'fee_schedule')
  if (ref.kind !== 'application' || choice === undefined) return null
  const elected = await electedFeeChoice(tx, ref, { choice, on: election.on }, signal)
  const [app] = await tx.select().from(applications).where(eq(applications.id, ref.id))
  if (elected === null || app === undefined) return null
  for (const row of await recomputedStages(tx, ref.id, signal)) {
    const ctx = await assessmentContext(tx, app, row.stage, signal)
    if (!computeVestedFees(elected.versions, ctx, elected.quantity).computation.complete) {
      return 'election_fees_incomplete'
    }
  }
  return null
}

export async function recomputeUnpaidFees(
  tx: Tx,
  election: { ref: CaseRef; on: CivilDate; recordedBy: AnyActor },
  signal: AbortSignal,
): Promise<void> {
  const { ref, on } = election
  if (ref.kind !== 'application') return
  const actor = await electionRecorder(tx, election.recordedBy, signal)
  for (const row of await recomputedStages(tx, ref.id, signal)) {
    const assessed = await assessFees(tx, ref.id, row.stage, actor, signal, undefined, on)
    if (!assessed.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'An elected fee schedule could not be priced', {
        applicationId: ref.id,
        stage: row.stage,
      })
    }
  }
}
