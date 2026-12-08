import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { resolveAuthority } from '@/features/lifecycle/steps/vocabulary/authority'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'
import type { Lifecycle, LifecycleState } from '@/features/packs/schema/lifecycle'

function opensHearingFrom(lifecycle: Lifecycle, state: string): boolean {
  return lifecycle.transitions.some(
    (t) =>
      (t.purpose === 'open_hearing' || t.purpose === 'accept') && [t.from].flat().includes(state),
  )
}

function mayHoldIn(app: ApplicationContext, lifecycle: Lifecycle): boolean {
  return (
    app.stateCategory === 'open' ||
    (app.stateCategory === 'intake' && opensHearingFrom(lifecycle, app.state))
  )
}

function pinnedOf(app: ApplicationContext): Lifecycle | null {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return null
  return pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
}

export function holdsHearingAuthority(app: ApplicationContext, boardKind: BoardKind): boolean {
  const lifecycle = pinnedOf(app)
  if (lifecycle === null) return true
  if (stateOf(lifecycle, app.state).authority !== boardKind) return false
  return mayHoldIn(app, lifecycle)
}

async function resolvedOf(
  db: DbOrTx,
  app: ApplicationContext,
  state: LifecycleState,
  signal: AbortSignal,
): Promise<string | null> {
  if (state.authorityBy === undefined) return state.authority ?? null
  const facts = await loadFactContext(db, { kind: 'application', id: app.id }, signal)
  return resolveAuthority(state, facts)
}

export async function hearingBoardByFact(
  db: DbOrTx,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<string | null> {
  const lifecycle = pinnedOf(app)
  const state = lifecycle?.states.find((s) => s.key === app.state)
  if (state?.authorityBy === undefined) return null
  return await resolvedOf(db, app, state, signal)
}

export async function holdsResolvedHearingAuthority(
  db: DbOrTx,
  app: ApplicationContext,
  boardKind: BoardKind,
  signal: AbortSignal,
): Promise<boolean> {
  const lifecycle = pinnedOf(app)
  if (lifecycle === null) return true
  const state = stateOf(lifecycle, app.state)
  if ((await resolvedOf(db, app, state, signal)) !== boardKind) return false
  return mayHoldIn(app, lifecycle)
}
