import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { staffMayRecordPurpose } from '@/features/lifecycle/kinds/applicationChecks'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'

export async function staffMayRecord(
  db: Db,
  actor: Actor,
  applicationId: string,
  purpose: MovePurpose,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app?.lifecycleKey == null || app.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no pinned application ${applicationId}`)
  }
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  const transition = lifecycle.transitions.find((t) => t.purpose === purpose)
  if (transition === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${lifecycle.key} has no ${purpose} move`)
  }
  return await staffMayRecordPurpose(db, actor, { app, transition, kindInput: null }, signal)
}
