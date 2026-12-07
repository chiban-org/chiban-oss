import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { isPackBoardKind } from '@/features/boards/boardFunctions'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { type StepAction, stepOutcomes } from '@/features/lifecycle/steps/params'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind } from '@/features/packs/schema'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { emitsFinalApproval, PROJECT_FINAL_APPROVAL } from './finalApprovalEvent'

export interface ProjectFinality {
  finalOn: CivilDate
  finalReviewBoard: BoardKind
}

export interface FinalApprovalMove {
  on: CivilDate
  board: BoardKind
  userId: string
  now: Date
}

export async function projectCaseFinality(
  db: DbOrTx,
  project: CaseRef,
): Promise<ProjectFinality | null> {
  const sources = new Set(
    (await caseEventsFor(db, project))
      .filter((e) => e.key === PROJECT_FINAL_APPROVAL && e.source === 'transition')
      .map((e) => e.sourceId),
  )
  const move = (await caseTransitionsFor(db, project))
    .filter((t) => t.supersededBy === null && sources.has(t.id))
    .at(-1)
  if (move === undefined || move.outcome === null || !isPackBoardKind(move.outcome)) return null
  return { finalOn: move.effectiveOn as CivilDate, finalReviewBoard: move.outcome }
}

function payloadFor(transition: LifecycleTransition, input: FinalApprovalMove) {
  const outcomes = stepOutcomes(transition.action)
  if (outcomes === null) return { acted_on: input.on }
  if (!outcomes.includes(input.board)) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The final approval move does not list this board', {
      transition: transition.key,
      board: input.board,
    })
  }
  return { acted_on: input.on, outcome: input.board }
}

export async function recordFinalApproval(
  tx: Tx,
  project: CaseRef,
  input: FinalApprovalMove,
  signal: AbortSignal,
): Promise<Result<void, 'already_final'>> {
  const row = await loadCaseRow(tx, project)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The project case has no lifecycle', { ...project })
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = lifecycle.transitions.find(
    (t) => emitsFinalApproval(t) && [t.from].flat().includes(row.state),
  )
  if (transition === undefined) return err('already_final')
  const moved = await runMove(
    tx,
    {
      case: project,
      transitionKey: transition.key,
      expectedRowVersion: row.rowVersion,
      payload: payloadFor(transition, input),
      effectiveOn: input.on,
      decidedBy: { kind: 'person', userId: input.userId },
      recordedBy: { kind: 'staff', userId: input.userId, roles: [] },
    },
    signal,
    input.now,
  )
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The final approval was not recorded', {
      ...project,
      error: moved.error,
    })
  }
  return ok(undefined)
}
