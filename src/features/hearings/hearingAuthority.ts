import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boards } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { resolveAuthority } from '@/features/lifecycle/steps/vocabulary/authority'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'
import type { Lifecycle, LifecycleState } from '@/features/packs/schema/lifecycle'
import { currentBinding } from '@/features/slots/caseBindings'
import { authoritySlotOf } from '@/features/slots/declaredSlots'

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

async function boundBoardKind(
  db: DbOrTx,
  app: ApplicationContext,
  authority: string | null,
): Promise<string | null> {
  if (authority === null || authoritySlotOf(authority) === undefined) return authority
  const binding = await currentBinding(db, { kind: 'application', id: app.id }, authority)
  if (binding?.boardId === null || binding?.boardId === undefined) return null
  const [board] = await db
    .select({ kind: boards.kind })
    .from(boards)
    .where(eq(boards.id, binding.boardId))
  return board?.kind ?? null
}

async function resolvedOf(
  db: DbOrTx,
  app: ApplicationContext,
  state: LifecycleState,
  signal: AbortSignal,
): Promise<string | null> {
  if (state.authorityBy === undefined) return await boundBoardKind(db, app, state.authority ?? null)
  const facts = await loadFactContext(db, { kind: 'application', id: app.id }, signal)
  return await boundBoardKind(db, app, resolveAuthority(state, facts))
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
