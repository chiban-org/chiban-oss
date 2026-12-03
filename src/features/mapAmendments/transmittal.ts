import { eq } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import { applications, legislativeTransmittals } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { latestRecommendation, moveSubstep } from './recommendationRows'

export type TransmittalError =
  | 'forbidden'
  | 'invalid_state'
  | 'not_found'
  | 'no_recommendation'
  | 'before_recommendation'
  | 'future_date'
  | 'already_transmitted'

export async function transmittalOf(
  db: DbOrTx,
  applicationId: string,
): Promise<{ transmittedOn: string } | null> {
  const [row] = await db
    .select({ transmittedOn: legislativeTransmittals.transmittedOn })
    .from(legislativeTransmittals)
    .where(eq(legislativeTransmittals.applicationId, applicationId))
  return row ?? null
}

export async function recordTransmittal(
  db: Db,
  actor: Actor,
  input: { applicationId: string; transmittedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, TransmittalError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.transmittedOn, now, signal)) return err('future_date')
  return await transactionResult<void, TransmittalError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    const latest = await latestRecommendation(tx, app.id)
    if (latest === null || latest.result === 'tie') return err('no_recommendation')
    if (input.transmittedOn < latest.votedOn) return err('before_recommendation')
    if ((await transmittalOf(tx, app.id)) !== null) return err('already_transmitted')
    await tx.insert(legislativeTransmittals).values({
      applicationId: app.id,
      transmittedOn: input.transmittedOn,
      recordedBy: actor.userId,
    })
    if (app.state === 'under_review') {
      const stepped = await moveSubstep(tx, actor, app, 'with_legislative_body', signal)
      if (!stepped.ok) return stepped
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'map_amendment.transmittal',
        entityType: 'application',
        entityId: app.id,
        after: { transmittedOn: input.transmittedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
