import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { admissibleRange, rangeScopeOf, withinRange } from '@/features/lifecycle/runner/dateRange'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type CureMoveError = 'invalid_transition' | 'date_out_of_range'

interface PinnedCase {
  id: string
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

interface CureMove {
  purpose: MovePurpose
  on: CivilDate
}

function refOf(caseId: string): CaseRef {
  return { kind: 'enforcement_case', id: caseId }
}

export async function cureMoveBlock(
  tx: Tx,
  row: PinnedCase,
  move: CureMove,
  run: { now: Date; signal: AbortSignal },
): Promise<CureMoveError | null> {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return 'invalid_transition'
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = lifecycle.transitions.find(
    (t) => t.purpose === move.purpose && [t.from].flat().includes(row.state),
  )
  if (transition === undefined) return 'invalid_transition'
  const range = await admissibleRange(tx, refOf(row.id), run, rangeScopeOf(transition))
  return withinRange(range, move.on) ? null : 'date_out_of_range'
}

export async function recordCureMove(
  tx: Tx,
  actor: Actor,
  move: CureMove & { caseId: string; payload: Record<string, unknown>; outcome?: string },
  run: { now: Date; signal: AbortSignal },
): Promise<Result<string, CureMoveError>> {
  const moved = await moveCase(
    tx,
    actor,
    {
      case: refOf(move.caseId),
      purpose: move.purpose,
      effectiveOn: move.on,
      payload: move.payload,
      ...(move.outcome === undefined ? {} : { outcome: move.outcome }),
    },
    run.signal,
    run.now,
  )
  if (moved.ok) return ok(moved.value.transitionId)
  if (moved.error === 'date_out_of_range') return err('date_out_of_range')
  if (moved.error === 'no_transition') return err('invalid_transition')
  throw new AppError(ErrorIds.ENF_INVARIANT, `The ${move.purpose} move was refused`, {
    error: moved.error,
  })
}
