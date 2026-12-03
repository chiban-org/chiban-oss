import { and, desc, eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, mapAmendmentRecommendations, type RecommendationRow } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { setSubstep } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
import { declaresSubstep } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { err, ok, type Result } from '@/types/result'

export async function recommendationRowsOf(
  db: DbOrTx,
  applicationId: string,
): Promise<RecommendationRow[]> {
  return await db
    .select()
    .from(mapAmendmentRecommendations)
    .where(eq(mapAmendmentRecommendations.applicationId, applicationId))
    .orderBy(desc(mapAmendmentRecommendations.recordedAt))
}

export async function latestRecommendation(
  db: DbOrTx,
  applicationId: string,
): Promise<RecommendationRow | null> {
  const rows = await recommendationRowsOf(db, applicationId)
  return rows.find((r) => r.result !== 'tie') ?? rows[0] ?? null
}

export async function hasForwardedRecommendation(tx: Tx, applicationId: string): Promise<boolean> {
  const latest = await latestRecommendation(tx, applicationId)
  return latest !== null && latest.result !== 'tie'
}

export async function hasTieRecommendation(tx: Tx, applicationId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: mapAmendmentRecommendations.id })
    .from(mapAmendmentRecommendations)
    .where(
      and(
        eq(mapAmendmentRecommendations.applicationId, applicationId),
        eq(mapAmendmentRecommendations.result, 'tie'),
      ),
    )
  return rows.length > 0
}

export async function tiedAfter(tx: Tx, applicationId: string, votedOn: string): Promise<boolean> {
  const rows = await recommendationRowsOf(tx, applicationId)
  return rows.some((r) => r.result === 'tie' && r.votedOn > votedOn)
}

export async function lockMapAmendment(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<Result<ApplicationContext, 'not_found' | 'not_a_map_amendment' | 'invalid_state'>> {
  await lockClosuresShared(tx)
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return err('not_found')
  if (legislativeBoardOf(app) === null) return err('not_a_map_amendment')
  if (app.state !== 'under_review') return err('invalid_state')
  return ok(app)
}

export async function moveSubstep(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  substep: string,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'invalid_state'>> {
  if (!declaresSubstep(app, app.state, substep)) return ok(undefined)
  const moved = await setSubstep(
    tx,
    actor,
    { applicationId: app.id, substep, expectedRowVersion: app.rowVersion },
    signal,
  )
  if (moved.ok) return ok(undefined)
  return err(moved.error === 'forbidden' ? 'forbidden' : 'invalid_state')
}
