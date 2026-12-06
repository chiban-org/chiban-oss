import { completenessCopy, offersCompleteness } from '@/features/applications/completenessStep'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { boardMeetingRow, boardVoteRow } from '../boardRequirements'
import { gateRow, type RowFacts } from '../requirementRows'
import type { PlanView, WorkPlanExtras } from '../workPlan'
import type { PlanBoard, Requirement, RequirementGroup } from '../workPlanTypes'
import { completes } from './moveWords'
import type { PlanInput } from './planInput'

export type PlanContext = {
  view: PlanView
  board: PlanBoard | null
  extras: WorkPlanExtras
  input: PlanInput
}

export function boardPlanOf(c: PlanContext): boolean {
  const kind = loadPack().classifications.find((k) => k.key === c.view.classification)?.boardKind
  return c.board !== null || kind != null
}

function titleOf(t: LifecycleTransition, boardPlan: boolean): string {
  if (completes(t) || t.purpose === 'accept' || t.purpose === 'open_hearing') {
    return boardPlan ? 'Before the hearing' : 'Before review starts'
  }
  if (t.purpose === 'decide') return 'Before the decision'
  if (t.purpose === 'issue') return 'Before it can be issued'
  return t.purpose === 'close' ? 'Before it can be closed' : `Before you ${t.label.toLowerCase()}`
}

function completenessRow(c: PlanContext): Requirement | null {
  const { view, extras } = c
  if (!offersCompleteness(view) || view.completedDate !== null) return null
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

function factsOf(c: PlanContext): RowFacts {
  const { view, extras } = c
  return {
    reviewers: extras.reviewers,
    regionalDetermined: view.regionalImpact.answer !== null,
    commissionNotified: view.regionalImpact.notices.some(
      (n) => n.recipientKind === 'regional_planning_commission' && n.method === 'certified_mail',
    ),
    abilities: extras.abilities,
    closure: extras.closure,
  }
}

function rowsOf(c: PlanContext, t: LifecycleTransition): Requirement[] {
  const { board, extras, input } = c
  const gates = (input.gates.get(t.key) ?? []).map((g) => gateRow(g, factsOf(c)))
  const lead = completes(t) ? [completenessRow(c)].filter((r) => r !== null) : []
  const rows = [...lead, ...gates]
  const boarded = t.purpose === 'accept' || t.purpose === 'open_hearing'
  if (!boarded || board === null || board.acceptance === 'staff') return rows
  if (board.acceptance !== 'board_vote') return [...rows, boardMeetingRow(board, extras.abilities)]
  const unmet = rows.some((r) => !r.done)
  return [
    boardMeetingRow(board, extras.abilities),
    ...rows,
    boardVoteRow(board, extras.abilities, unmet),
  ]
}

export function followedMoves(c: PlanContext): LifecycleTransition[] {
  const { board, input } = c
  const opensHearing = input.next.some((t) => t.purpose === 'open_hearing')
  if (board?.acceptance !== 'hearing_opens' || !opensHearing) return input.next
  return input.next.filter((t) => t.purpose !== 'accept')
}

export function groupsOf(c: PlanContext): RequirementGroup[] {
  const { board, input } = c
  const boardPlan = boardPlanOf(c)
  const ownBoardDecision = (t: LifecycleTransition) =>
    t.purpose === 'decide' && board !== null && t.actors[0] === board.boardKind
  const steps = followedMoves(c).filter((t) => !ownBoardDecision(t))
  const ahead = boardPlan ? [] : input.ahead
  return [...steps, ...ahead]
    .map((t) => ({
      to: null,
      transitionKey: t.key,
      title: titleOf(t, boardPlan),
      rows: rowsOf(c, t),
    }))
    .filter((g) => g.rows.length > 0)
}
