import { HELD_ISSUE_COPY } from '@/features/enforcement/holdCopy'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { meetingStep } from '../boardRequirements'
import { meetingConflict, meetingDeadline } from '../meetingDeadline'
import type { PlanView, WorkPlanExtras } from '../workPlan'
import {
  addWarning,
  type PlanBoard,
  type PlanEnding,
  type Requirement,
  type WorkPlan,
} from '../workPlanTypes'
import { DRAFT_SENTENCE } from '../workSentence'
import { taskOfMove } from './moveWords'
import { boardPlanOf, followedMoves, groupsOf, type PlanContext } from './planGroups'
import type { PlanInput } from './planInput'
import { moveRow, nowStep, type PlanMovesView, planMoves } from './planMoves'
import { planSentence } from './planSentence'

const EMPTY: Omit<WorkPlan, 'state' | 'sentence'> = { now: null, groups: [], terminal: [] }

function movesOf(c: PlanContext): Requirement[] {
  const { board, extras, input } = c
  const view: PlanMovesView = {
    available: input.available,
    blocked: input.blocked,
    gates: input.gates,
    lifecycle: input.lifecycle,
    abilities: extras.abilities,
    boardKind: board?.boardKind ?? null,
    boardPlan: boardPlanOf(c),
    closesOn: input.closesOn,
  }
  const offered = planMoves(view)
  return followedMoves(c).flatMap((t) => {
    const found = offered.find((r) => r.key === `move:${t.key}`)
    return found === undefined ? [moveRow(t.key, t.label, view, false)] : [found]
  })
}

function endingsOf(input: PlanInput, now: WorkPlan['now']): PlanEnding[] {
  const inCard = now?.action?.kind === 'move' ? now.action.transitionKey : undefined
  const blocked = new Set(input.blockedKeys)
  const certifies = input.closesOn === 'certificate_of_occupancy'
  return input.offeredMoves.flatMap((m) => {
    const t = input.lifecycle.transitions.find((x) => x.key === m.transitionKey)
    const ends = t?.purpose === 'withdraw' || (t?.purpose === 'close' && !certifies)
    if (!ends || blocked.has(m.transitionKey) || m.transitionKey === inCard) return []
    return [{ transitionKey: m.transitionKey, task: taskOfMove(t, m.label, {}) }]
  })
}

function inspectionNow(now: WorkPlan['now'], c: PlanContext): WorkPlan['now'] {
  const step = c.extras.inspection
  if (now === null || step == null || !c.extras.abilities.has('record_inspection_result')) {
    return now
  }
  return {
    key: 'inspection.result',
    task: step.task,
    actor: 'inspector',
    note: step.note,
    action: { kind: 'record_inspection_result' },
    secondary: now.secondary,
    warnings: now.warnings,
  }
}

export function pinnedPlan(
  view: PlanView,
  board: PlanBoard | null,
  extras: WorkPlanExtras,
  input: PlanInput,
): WorkPlan {
  const base = { state: view.state }
  if (input.state === PRE_FILING_STATE) return { ...base, ...EMPTY, sentence: DRAFT_SENTENCE }
  if (input.status.terminal) {
    return { ...base, ...EMPTY, sentence: planSentence(input.status, null) }
  }
  const c: PlanContext = { view, board, extras, input }
  const groups = groupsOf(c)
  const conflict =
    board === null || input.status.category !== 'intake'
      ? null
      : meetingConflict(board, meetingDeadline(view.clocks, board))
  const now = inspectionNow(
    meetingStep(
      nowStep({ groups, moves: movesOf(c) }, { list: input.substeps, current: input.substep }),
      board,
      conflict,
      extras.abilities,
    ),
    c,
  )
  const sentence =
    now?.key === 'inspection.result' && extras.inspection != null
      ? extras.inspection.sentence
      : planSentence(
          input.status,
          now,
          { board: board?.boardName ?? null, responsible: extras.responsible },
          view.clocks,
        )
  const warnings = [
    extras.lateAppeal == null ? null : { key: 'appeal.late', text: extras.lateAppeal },
    view.heldParcel === true ? { key: 'parcel.held', text: HELD_ISSUE_COPY } : null,
    conflict === null ? null : { key: 'board.meeting.deadline', text: conflict.warning },
    board?.missingBoard == null ? null : { key: 'board.missing', text: board.missingBoard },
  ]
  return warnings.reduce<WorkPlan>((acc, w) => (w === null ? acc : addWarning(acc, w)), {
    ...base,
    sentence,
    now,
    groups,
    terminal: [],
    endings: endingsOf(input, now),
  })
}
