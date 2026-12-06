import type { DbOrTx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { type CoreState, isCoreState } from './states'

export async function pinnedNextTransitions(
  db: DbOrTx,
  query: { applicationId: string; viewer: Actor; signal: AbortSignal; now: Date },
): Promise<CoreState[]> {
  const { applicationId, viewer, signal, now } = query
  const ref = { kind: 'application', id: applicationId } as const
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const targets = new Set<CoreState>()
  for (const move of await availableMoves(db, ref, viewer, signal, now)) {
    const to = lifecycle.transitions.find((t) => t.key === move.transitionKey)?.to
    const keys = to === undefined ? [] : typeof to === 'string' ? [to] : Object.values(to)
    for (const key of keys) if (isCoreState(key)) targets.add(key)
  }
  return [...targets]
}
