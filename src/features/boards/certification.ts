import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, selectmenCertifications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { recordPinnedCertification } from '@/features/boards/pinnedCertification'
import type { GateResult } from '@/features/gates/evaluateGates'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type CertificationError =
  | 'forbidden'
  | 'not_found'
  | 'not_under_review'
  | 'clock_not_overdue'
  | 'invalid_state'
  | 'future_date'
  | { gateBlocked: GateResult[] }

async function recordCertificationRow(
  tx: Tx,
  actor: Actor,
  input: {
    applicationId: string
    requestedOn: CivilDate
    outcome: 'pending' | 'certified' | 'refused'
  },
  decidedOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await tx.insert(selectmenCertifications).values({
    applicationId: input.applicationId,
    requestedOn: input.requestedOn,
    outcome: input.outcome,
    decidedOn: input.outcome === 'certified' ? decidedOn : null,
    recordedBy: actor.userId,
  })
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: `board.certification.${input.outcome}`,
      entityType: 'application',
      entityId: input.applicationId,
      after: {
        requestedOn: input.requestedOn,
        decidedOn: input.outcome === 'certified' ? decidedOn : null,
      },
    },
    signal,
  )
}

export async function recordSelectmenCertification(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    requestedOn: CivilDate
    outcome: 'pending' | 'certified' | 'refused'
    decidedOn?: CivilDate
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, CertificationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<void, CertificationError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    if (app.lifecycleKey === null) return err('not_under_review')
    const decidedOn = input.decidedOn ?? input.requestedOn
    if (await isAfterTownToday(tx, decidedOn, now, signal)) return err('future_date')
    const pinned = await recordPinnedCertification(
      tx,
      actor,
      app,
      { requestedOn: input.requestedOn, outcome: input.outcome, decidedOn },
      { signal, now },
    )
    if (!pinned.ok) return pinned
    await recordCertificationRow(tx, actor, input, decidedOn, signal)
    return ok(undefined)
  })
}
