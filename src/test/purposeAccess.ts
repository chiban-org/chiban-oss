import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { staffMayRecordPurpose } from '@/features/lifecycle/kinds/applicationChecks'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export async function staffMayRecord(
  db: Db,
  actor: Actor,
  applicationId: string,
  purpose: MovePurpose,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, `no application ${applicationId}`)
  const transition = { purpose } as LifecycleTransition
  return await staffMayRecordPurpose(db, actor, { app, transition, kindInput: null }, signal)
}
