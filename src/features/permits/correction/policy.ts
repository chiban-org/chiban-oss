import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { mayActOnApplication } from '@/features/authz/classificationScope'
import { isIssuedApplication } from '@/features/lifecycle/applicationStanding'
import { hasFullRecordAccess } from '@/features/projects/access'

export async function isCorrectablePermit(
  db: DbOrTx,
  app: Pick<ApplicationContext, 'id' | 'stateCategory' | 'closureReason'>,
): Promise<boolean> {
  if (app.stateCategory === 'closed_approved') return app.closureReason === 'issuance'
  return await isIssuedApplication(db, app.id, app.stateCategory)
}

export async function mayCorrectPermits(
  db: DbOrTx,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  if (!hasFullRecordAccess(actor)) return false
  const amends = await mayActOnApplication(
    db,
    actor,
    'application.amend_after_review',
    applicationId,
    signal,
  )
  return amends && (await mayActOnApplication(db, actor, 'permit.issue', applicationId, signal))
}
