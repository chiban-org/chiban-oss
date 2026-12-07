import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { loadPack } from '@/features/packs/loadPack'

export async function acceptsAppealOnCases(
  db: DbOrTx,
  app: Pick<ApplicationContext, 'id' | 'stateCategory'>,
): Promise<boolean> {
  if (app.stateCategory !== 'active') return false
  const refusing = new Set(
    (loadPack().holdKinds ?? []).filter((k) => k.admitsAppeals === false).map((k) => k.key),
  )
  const holds = await activeHolds(db, { kind: 'application', id: app.id })
  return !holds.some((h) => refusing.has(h.holdKind))
}
