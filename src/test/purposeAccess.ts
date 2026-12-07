import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { staffMayRecordPurpose } from '@/features/lifecycle/kinds/applicationChecks'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

function leavesState(transition: LifecycleTransition, state: string): boolean {
  return Array.isArray(transition.from)
    ? transition.from.includes(state)
    : transition.from === state
}

function pinnedTransition(app: ApplicationContext, purpose: MovePurpose): LifecycleTransition {
  const lifecycle = (loadPack().lifecycles ?? []).find(
    (l) => l.key === app.lifecycleKey && l.version === app.lifecycleVersion,
  )
  const found = lifecycle?.transitions.find(
    (t) => t.purpose === purpose && leavesState(t, app.state),
  )
  return found ?? ({ purpose } as LifecycleTransition)
}

export async function staffMayRecord(
  db: Db,
  actor: Actor,
  applicationId: string,
  purpose: MovePurpose,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, `no application ${applicationId}`)
  const transition = pinnedTransition(app, purpose)
  return await staffMayRecordPurpose(db, actor, { app, transition, kindInput: null }, signal)
}
