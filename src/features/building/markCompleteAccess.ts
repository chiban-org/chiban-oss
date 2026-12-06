import type { DbOrTx } from '@/db/client'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { mayActOnClassification } from '@/features/authz/classificationScope'
import { acceptanceOf } from '@/features/boards/acceptanceStep'
import { loadPack } from '@/features/packs/loadPack'

export function acceptsOnStaffCompleteness(classificationKey: string | undefined): boolean {
  return (
    acceptanceOf(loadPack().classifications.find((c) => c.key === classificationKey)) === 'staff'
  )
}

export async function mayCompleteApplication(
  db: DbOrTx,
  actor: Actor,
  app: ApplicationContext | null,
  signal: AbortSignal,
): Promise<boolean> {
  const classification = app?.typeBody.classification
  if (acceptsOnStaffCompleteness(classification)) {
    return await hasCapability(db, actor.userId, 'board.record', signal)
  }
  if (await hasCapability(db, actor.userId, 'application.manage', signal)) return true
  return await mayActOnClassification(db, actor, 'permit.issue', classification, signal)
}

export async function mayMarkComplete(
  db: DbOrTx,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, signal)
  return await mayCompleteApplication(db, actor, app, signal)
}
