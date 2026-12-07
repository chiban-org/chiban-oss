import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appeals } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError } from '@/features/lifecycle/runner/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { LifecycleTransition } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

function leavesFrom(t: LifecycleTransition, state: string): boolean {
  return Array.isArray(t.from) ? t.from.includes(state) : t.from === state
}

async function courtOf(tx: Tx, appealId: string): Promise<string> {
  const [row] = await tx
    .select({ routeKey: appeals.routeKey })
    .from(appeals)
    .where(eq(appeals.id, appealId))
  return activePack().appealRoutes.find((r) => r.key === row?.routeKey)?.label ?? 'Court'
}

function deciderOf(actor: Actor, t: LifecycleTransition): DeciderRef {
  return t.actors.includes('court')
    ? { kind: 'reserved', actor: 'court' }
    : { kind: 'person', userId: actor.userId }
}

export async function recordRulingMove(
  tx: Tx,
  actor: Actor,
  ruling: { appealId: string; ruledOn: CivilDate; outcome: string },
  run: { signal: AbortSignal; now: Date },
): Promise<Result<void, MoveError>> {
  const ref: CaseRef = { kind: 'appeal', id: ruling.appealId }
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('invalid_transition')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const t = lifecycle.transitions.find(
    (c) => c.action.type === 'court_ruling' && leavesFrom(c, row.state),
  )
  if (t === undefined) return err('invalid_transition')
  const moved = await runMove(
    tx,
    {
      case: ref,
      transitionKey: t.key,
      expectedRowVersion: row.rowVersion,
      payload: {
        outcome: ruling.outcome,
        ruled_on: ruling.ruledOn,
        court: await courtOf(tx, ruling.appealId),
      },
      effectiveOn: ruling.ruledOn,
      decidedBy: deciderOf(actor, t),
      recordedBy: actor,
    },
    run.signal,
    run.now,
  )
  return moved.ok ? ok(undefined) : err(moved.error)
}
