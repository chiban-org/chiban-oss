import { completenessCopy, offersCompleteness } from '@/features/applications/completenessStep'
import { HELD_ISSUE_COPY } from '@/features/enforcement/holdCopy'
import { loadPack } from '@/features/packs/loadPack'
import { boardMeetingRow, boardVoteRow, meetingStep } from './boardRequirements'
import { meetingConflict, meetingDeadline } from './meetingDeadline'
import { type NextStepPlan, planNextStep } from './nextStep'
import { type ClosureFacts, gateRow, type RowFacts } from './requirementRows'
import type { StaffApplicationView } from './staffApplicationView'
import { type CoreState, isTerminalState } from './states'
import { requirementTargets } from './workPath'
import { type LegislativeWait, legislativeStep } from './workPlanLegislative'
import {
  addWarning,
  type InspectionStep,
  type NowStep,
  type PlanAction,
  type PlanActionKind,
  type PlanBoard,
  type PlanWarning,
  type Requirement,
  type RequirementGroup,
  type WorkPlan,
} from './workPlanTypes'

import { workSentence } from './workSentence'

export type PlanView = Pick<
  StaffApplicationView,
  | 'state'
  | 'isBuildingPermit'
  | 'classification'
  | 'completedDate'
  | 'nextTransitions'
  | 'allowedMoves'
  | 'gates'
  | 'gatesAhead'
  | 'allowsDirectIssue'
  | 'clocks'
  | 'regionalImpact'
  | 'heldParcel'
>

export interface WorkPlanExtras {
  reviewers: number
  abilities: ReadonlySet<PlanActionKind>
  responsible: string | null
  inspection?: InspectionStep | null
  closure?: ClosureFacts
  lateAppeal?: string | null
  legislative?: LegislativeWait | null
}

const MOVE_TASKS: ReadonlyMap<CoreState, string> = new Map([
  ['under_review', 'Start the review'],
  ['decided', 'Record the decision'],
  ['issued', 'Issue the permit'],
  ['closed', 'Close the permit'],
  ['denied', 'Deny the application'],
  ['withdrawn', 'Withdraw the application'],
])

const STAFF_MOVE_TASKS: ReadonlyMap<CoreState, string> = new Map([
  ['decided', 'Approve the application'],
])

const BOARD_MOVE_TASKS: ReadonlyMap<CoreState, string> = new Map([
  ['issued', 'Mark the approval in effect'],
])

export function moveTask(to: CoreState, board: boolean): string {
  const own = (board ? BOARD_MOVE_TASKS : STAFF_MOVE_TASKS).get(to)
  return own ?? MOVE_TASKS.get(to) ?? to
}

export function hasBoardClassification(classification: string | null | undefined): boolean {
  return loadPack().classifications.find((c) => c.key === classification)?.boardKind != null
}

function isBoardPlan(view: PlanView, board: PlanBoard | null): boolean {
  return board !== null || hasBoardClassification(view.classification)
}

function groupTitle(to: CoreState, board: boolean): string {
  if (to === 'under_review') return board ? 'Before the hearing' : 'Before review starts'
  if (to === 'decided') return 'Before the decision'
  if (to === 'issued') return 'Before it can be issued'
  return 'Before it can be closed'
}

const COMPLETENESS_STATES: readonly CoreState[] = ['submitted', 'under_review']

function completenessRow(view: PlanView, extras: WorkPlanExtras): Requirement | null {
  if (!offersCompleteness(view) || view.completedDate !== null) return null
  if (!COMPLETENESS_STATES.includes(view.state)) return null
  return {
    key: 'completeness',
    label: 'Marked complete',
    done: false,
    detail: completenessCopy(view).detail,
    task: 'Mark the application complete',
    actor: 'town',
    anchor: 'completeness',
    action: extras.abilities.has('mark_complete') ? { kind: 'mark_complete' } : null,
    gate: null,
  }
}

function groupOrder(view: PlanView, board: boolean, moves: NextStepPlan): CoreState[] {
  const targets = requirementTargets(view.state, view, board)
  const lead = moves.lead?.to
  const extra =
    lead !== undefined && !targets.includes(lead) && !isTerminalState(lead) ? [lead] : []
  return [...extra, ...targets]
}

function groupRows(view: PlanView, board: PlanBoard | null, to: CoreState, extras: WorkPlanExtras) {
  const facts: RowFacts = {
    reviewers: extras.reviewers,
    regionalDetermined: view.regionalImpact.answer !== null,
    commissionNotified: view.regionalImpact.notices.some(
      (n) => n.recipientKind === 'regional_planning_commission' && n.method === 'certified_mail',
    ),
    abilities: extras.abilities,
    closure: extras.closure,
  }
  const results = [...view.gates, ...view.gatesAhead].find((g) => g.to === to)?.results ?? []
  const rows = results.map((gate) => gateRow(gate, facts))
  if (board === null || view.state !== 'submitted' || to !== 'under_review') return rows
  if (board.acceptance === 'staff') return rows
  const unmet = rows.some((r) => !r.done)
  if (board.acceptance !== 'board_vote') return [...rows, boardMeetingRow(board, extras.abilities)]
  return [
    boardMeetingRow(board, extras.abilities),
    ...rows,
    boardVoteRow(board, extras.abilities, unmet),
  ]
}

function buildGroups(
  view: PlanView,
  board: PlanBoard | null,
  moves: NextStepPlan,
  extras: WorkPlanExtras,
): RequirementGroup[] {
  const order = groupOrder(view, board !== null, moves)
  const complete = completenessRow(view, extras)
  return order
    .map((to, index) => ({
      to,
      title: groupTitle(to, board !== null),
      rows: [
        ...(index === 0 && complete !== null ? [complete] : []),
        ...groupRows(view, board, to, extras),
      ],
    }))
    .filter((group) => group.rows.length > 0)
}

function stepFrom(row: Requirement, secondary: PlanAction[]): NowStep {
  const note = row.detail === '' ? null : row.detail
  return {
    key: row.key,
    task: row.task,
    actor: row.actor,
    note,
    action: row.action,
    secondary,
    warnings: [],
  }
}

function moveStep(
  moves: NextStepPlan,
  secondary: PlanAction[],
  facts: { held: boolean; board: boolean },
): NowStep | null {
  if (moves.lead === null) return null
  const { to } = moves.lead
  const { held } = facts
  const step = {
    key: `move:${to}`,
    task: moveTask(to, facts.board),
    actor: 'town' as const,
    secondary,
    warnings: [],
  }
  return moves.leadAllowed
    ? { ...step, note: null, action: { kind: 'move', to } }
    : {
        ...step,
        note: held && to === 'issued' ? null : 'Your role cannot make this move.',
        action: null,
      }
}

function nowStep(
  view: PlanView,
  board: PlanBoard | null,
  groups: RequirementGroup[],
  moves: NextStepPlan,
  legislative: LegislativeWait | null,
): NowStep | null {
  if (view.state === 'draft' || isTerminalState(view.state)) return null
  const secondary = moves.secondary.map((to): PlanAction => ({ kind: 'move', to }))
  const leadTo = board !== null && view.state === 'submitted' ? 'under_review' : moves.lead?.to
  const first = groups.find((g) => g.to === leadTo)?.rows.find((r) => !r.done)
  if (first !== undefined) return stepFrom(first, secondary)
  if (board !== null && view.state === 'under_review') {
    if (legislative != null) return legislativeStep(legislative, secondary)
    return {
      key: 'board.hearing',
      task: 'Hold the hearing and record the decision',
      actor: 'board',
      note: null,
      action: null,
      secondary,
      warnings: [],
    }
  }
  return moveStep(moves, secondary, {
    held: view.heldParcel === true,
    board: isBoardPlan(view, board),
  })
}

function inspectionNow(now: NowStep | null, extras: WorkPlanExtras): NowStep | null {
  const step = extras.inspection
  if (now === null || step == null || !extras.abilities.has('record_inspection_result')) return now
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

function missingBoardWarning(board: PlanBoard | null): PlanWarning | null {
  return board?.missingBoard == null ? null : { key: 'board.missing', text: board.missingBoard }
}

function withWarnings(plan: WorkPlan, warnings: (PlanWarning | null)[]): WorkPlan {
  return warnings.reduce<WorkPlan>(
    (acc, warning) => (warning === null ? acc : addWarning(acc, warning)),
    plan,
  )
}

export function planWork(
  view: PlanView,
  board: PlanBoard | null,
  extras: WorkPlanExtras,
): WorkPlan {
  const moves = planNextStep(view.nextTransitions, view.gates, view.allowedMoves)
  const groups = buildGroups(view, board, moves, extras)
  const conflict =
    board === null || view.state !== 'submitted'
      ? null
      : meetingConflict(board, meetingDeadline(view.clocks, board))
  const now = inspectionNow(
    meetingStep(
      nowStep(view, board, groups, moves, extras.legislative ?? null),
      board,
      conflict,
      extras.abilities,
    ),
    extras,
  )
  const inCard = now?.action?.kind === 'move' ? now.action.to : null
  const plan: WorkPlan = {
    state: view.state,
    sentence:
      now?.key === 'inspection.result' && extras.inspection != null
        ? extras.inspection.sentence
        : workSentence(view, now, {
            board:
              now?.key === 'legislative.action'
                ? (extras.legislative?.boardName ?? null)
                : (board?.boardName ?? null),
            responsible: extras.responsible,
          }),
    now,
    groups,
    terminal: moves.terminal.filter((to) => to !== inCard),
  }
  return withWarnings(plan, [
    extras.lateAppeal == null ? null : { key: 'appeal.late', text: extras.lateAppeal },
    view.heldParcel === true ? { key: 'parcel.held', text: HELD_ISSUE_COPY } : null,
    conflict === null ? null : { key: 'board.meeting.deadline', text: conflict.warning },
    missingBoardWarning(board),
  ])
}
